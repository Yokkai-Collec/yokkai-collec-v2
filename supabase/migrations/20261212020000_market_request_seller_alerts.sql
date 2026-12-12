begin;
set local lock_timeout='5s';

-- Missing preference means enabled. Never overwrite an explicit opt-out.
alter table public.market_request_preferences alter column enabled set default true;

create table public.market_request_alert_items (
  notice_id uuid not null references public.notifications(id) on delete cascade,
  request_id uuid not null references public.market_requests(id) on delete cascade,
  primary key(notice_id,request_id)
);
alter table public.market_request_alert_items enable row level security;
revoke all on public.market_request_alert_items from public,anon,authenticated,service_role;
create index market_request_alert_request on public.market_request_alert_items(request_id);
create index market_request_seller_notice on public.notifications(user_id,created_at desc) where type='market_request_open';
insert into public.market_request_alert_items
  select n.id,r.id from public.notifications n join public.market_requests r on r.id=n.reference_id
  where n.type='market_request_open';

-- Process a whole lot in recipient order. Only new reservations enter this
-- helper, so retrying the same client keys can never fan out another alert.
create function public.notify_market_request_sellers(p_ids uuid[]) returns void
language plpgsql set search_path='' as $$
declare
  recipient record;
  fresh uuid[];
  notice uuid;
begin
  if cardinality(p_ids)=0 then return; end if;
  for recipient in
    select u.user_id,array_agg(distinct r.id) ids
    from public.market_requests r join public.user_cards u
      on (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    left join public.market_request_preferences pref on pref.user_id=u.user_id
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and u.user_id<>r.buyer_id
      and r.status='open' and r.expires_at>clock_timestamp() and coalesce(pref.enabled,true)
      and public.market_request_copy_eligible(u)
    group by u.user_id
    having public.wall_actor_visible(u.user_id) and not public.users_blocked(auth.uid(),u.user_id)
    order by u.user_id
  loop
    -- Different buyers may target the same seller concurrently.
    perform pg_advisory_xact_lock(hashtextextended('market-request-alert:'||recipient.user_id::text,0));
    with allowed as (
      insert into public.market_request_notification_limits(user_id,card_id,notified_at)
        select recipient.user_id,card_id,clock_timestamp() from public.market_requests
        where id=any(recipient.ids) group by card_id
      on conflict(user_id,card_id) do update set notified_at=excluded.notified_at
        where market_request_notification_limits.notified_at<=clock_timestamp()-interval '24 hours'
      returning card_id
    )
    select array_agg(r.id order by r.price desc,r.id) into fresh
      from public.market_requests r join allowed using(card_id) where r.id=any(recipient.ids);
    if fresh is null then continue; end if;

    select id into notice from public.notifications
      where user_id=recipient.user_id and type='market_request_open'
        and created_at>clock_timestamp()-interval '1 hour'
      order by created_at desc limit 1 for update;
    if notice is null then
      insert into public.notifications(user_id,type,reference_id,created_at)
        values(recipient.user_id,'market_request_open',fresh[1],clock_timestamp()) returning id into notice;
    else
      -- Realtime refreshes the bell. Keeping created_at and read_at avoids
      -- another push and a new unread badge for a previously opened group.
      update public.notifications set reference_id=fresh[1] where id=notice;
    end if;
    if notice is not null then
      insert into public.market_request_alert_items(notice_id,request_id) select notice,unnest(fresh);
    end if;
  end loop;
end $$;
revoke all on function public.notify_market_request_sellers(uuid[]) from public,anon,authenticated,service_role;

create function public.reserve_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null, out request_id uuid, out is_new boolean)
language plpgsql set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; card public.cards%rowtype; variant public.card_rarity;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 perform public.lock_market_request_accounts(array[player]);
 if p_price is null or p_price<10 or p_client_key is null or p_shiny is null or p_evolved is null then raise exception 'INVALID_REQUEST'; end if;
 select * into card from public.cards where id=p_card_id;
 if not found then raise exception 'REQUEST_CARD_INVALID'; end if;
 variant:=coalesce(p_rarity::public.card_rarity,card.rarete_base);
 if variant<>card.rarete_base or (p_shiny and variant not in('SSR','LR')) or (p_evolved and not ((variant='SSR' and p_shiny) or variant='LR')) then raise exception 'REQUEST_CARD_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||player::text,0));
 select * into r from public.market_requests where buyer_id=player and client_key=p_client_key;
 if found then
   if (r.card_id,r.price,r.rarity,r.is_shiny,r.is_evolved) is distinct from (p_card_id,p_price,variant,p_shiny,p_evolved) then raise exception 'REQUEST_RETRY_MISMATCH'; end if;
   request_id:=r.id; is_new:=false; return;
 end if;
 -- Serialize the supply check with removal of the last copy, including concurrent locks.
 perform pg_advisory_xact_lock_shared(hashtextextended('market-request-supply:'||p_card_id::text,0));
 if not public.market_request_has_unlocked_copy(player,p_card_id,variant,p_shiny,p_evolved) then
   raise exception 'REQUEST_NO_UNLOCKED_COPY' using detail=p_card_id::text;
 end if;
 select * into r from public.market_requests where buyer_id=player and card_id=p_card_id and rarity=variant
   and is_shiny=p_shiny and is_evolved=p_evolved and status='open' for update;
 if found then
   if r.expires_at>clock_timestamp() then raise exception 'REQUEST_ALREADY_OPEN'; end if;
   perform public.close_market_request(r.id,'expired');
 end if;
 perform public.debit_karas(player,p_price);
 insert into public.market_requests(buyer_id,card_id,rarity,is_shiny,is_evolved,price,client_key,expires_at)
 select player,p_card_id,variant,p_shiny,p_evolved,p_price,p_client_key,clock_timestamp()+lifetime from public.market_request_config
 returning id into request_id;
 if request_id is null then raise exception 'REQUEST_CONFIG_MISSING'; end if;
 is_new:=true;
end $$;
revoke all on function public.reserve_market_request(uuid,integer,uuid,boolean,boolean,text) from public,anon,authenticated,service_role;

create or replace function public.create_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare reservation record;
begin
  select * into reservation from public.reserve_market_request(p_card_id,p_price,p_client_key,p_shiny,p_evolved,p_rarity);
  if reservation.is_new then perform public.notify_market_request_sellers(array[reservation.request_id]); end if;
  return reservation.request_id;
end $$;

create or replace function public.create_market_requests(p_requests jsonb) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare item record; reservation record; fresh uuid[]:='{}'; result uuid[] := '{}';
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_requests is null or jsonb_typeof(p_requests)<>'array' then raise exception 'INVALID_REQUEST'; end if;
  if jsonb_array_length(p_requests)<1 then raise exception 'INVALID_REQUEST'; end if;
  if jsonb_array_length(p_requests)>1000 then raise exception 'REQUEST_BATCH_TOO_LARGE'; end if;
  if exists(select 1 from jsonb_array_elements(p_requests) value
    where jsonb_typeof(value)<>'object' or jsonb_typeof(value->'price') is distinct from 'number') then
    raise exception 'INVALID_REQUEST';
  end if;
  if (select count(distinct client_key) from jsonb_to_recordset(p_requests) as x(client_key uuid))<>jsonb_array_length(p_requests) then
    raise exception 'INVALID_REQUEST';
  end if;
  perform public.lock_market_request_accounts(array[auth.uid()]);
  perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||auth.uid()::text,0));
  -- Take all supply locks in card order before locking any requests or wallets.
  perform pg_advisory_xact_lock_shared(hashtextextended('market-request-supply:'||cards.card_id::text,0))
    from (select distinct card_id from jsonb_to_recordset(p_requests) as x(card_id uuid) order by card_id) cards;
  -- Acquire every existing order before the first wallet debit, like fill/cancel/expiry.
  perform 1 from public.market_requests r where r.buyer_id=auth.uid() and (
    r.client_key in (select client_key from jsonb_to_recordset(p_requests) as x(client_key uuid))
    or (r.status='open' and r.card_id in (select card_id from jsonb_to_recordset(p_requests) as x(card_id uuid))))
    order by r.id for update;
  for item in select * from jsonb_to_recordset(p_requests) as x(card_id uuid,price integer,client_key uuid,shiny boolean,evolved boolean,rarity text)
    order by card_id,client_key loop
    select * into reservation from public.reserve_market_request(item.card_id,item.price,item.client_key,
      coalesce(item.shiny,false),coalesce(item.evolved,false),item.rarity);
    result:=array_append(result,reservation.request_id);
    if reservation.is_new then fresh:=array_append(fresh,reservation.request_id); end if;
  end loop;
  perform public.notify_market_request_sellers(fresh);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
  raise exception 'INVALID_REQUEST';
end $$;

drop function public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text);
create function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc',p_notice uuid default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare player uuid:=auth.uid(); result jsonb;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_sort is null or p_sort not in ('desc','asc','end') then raise exception 'INVALID_MARKET_FILTER'; end if;
 select coalesce(jsonb_agg(item order by case when p_sort='asc' then price end,case when p_sort='desc' then -price end,case when p_sort='end' then expires_at end,price desc,created_at,id),'[]'::jsonb) into result from (
 select r.price,r.created_at,r.expires_at,r.id,jsonb_build_object('id',r.id,'buyerId',r.buyer_id,'buyer',jsonb_build_object('pseudo',p.pseudo,'avatarUrl',p.avatar_url,'profileStyle',public.billing_profile_cosmetics(r.buyer_id)),'price',r.price,'net',r.price,
   'status',case when r.status='open' and r.expires_at<=clock_timestamp() then 'expired' else r.status end,'refundPending',r.status='open' and r.expires_at<=clock_timestamp(),
   'expiresAt',r.expires_at,'createdAt',r.created_at,'mine',r.buyer_id=player,
   'saleId',(select id from public.auctions where buy_request_id=r.id),
   'card',jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,'rarity',r.rarity,'image',c.image_url,'shiny',r.is_shiny,'isEvolved',r.is_evolved),
   'copies',(select coalesce(jsonb_agg(jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention) order by uc.date_obtention,uc.id),'[]'::jsonb) from public.user_cards uc
     where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc))
 ) item
 from public.market_requests r join public.cards c on c.id=r.card_id join public.user_profiles p on p.user_id=r.buyer_id
 where (not p_mine or r.buyer_id=player) and (p_mine or (r.status='open' and r.expires_at>clock_timestamp() and public.market_request_has_unlocked_copy(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)))
   and (p_notice is null or (
     not p_mine and r.buyer_id<>player and not public.users_blocked(player,r.buyer_id)
     and exists(select 1 from public.market_request_alert_items i join public.notifications n on n.id=i.notice_id
       where i.notice_id=p_notice and n.user_id=player and n.type='market_request_open' and i.request_id=r.id)
   ))
   and (p_card_id is null or c.id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
   and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved) and (coalesce(p_rarity,'')='' or r.rarity::text=any(public.card_filter_values(upper(p_rarity))))
   and (coalesce(p_category,'')='' or c.categorie=p_category)
   and ((not p_owned and p_notice is null) or exists(select 1 from public.user_cards uc where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc)))
 order by case when p_sort='asc' then r.price end,case when p_sort='desc' then -r.price end,case when p_sort='end' then r.expires_at end,r.price desc,r.created_at,r.id limit least(100,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 ) page;
 return jsonb_build_object('items',result,'categories',coalesce((select jsonb_agg(category order by category) from (select distinct c.categorie category from public.market_requests r join public.cards c on c.id=r.card_id where (not p_mine or r.buyer_id=player) and (p_mine or (r.status='open' and r.expires_at>clock_timestamp() and public.market_request_has_unlocked_copy(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)))) categories),'[]'::jsonb),'notificationsEnabled',coalesce((select enabled from public.market_request_preferences where user_id=player),true));
end $$;

revoke all on function public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid) to authenticated;

create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then coalesce((
      select jsonb_build_object('cardName',c.nom,'karaAmount',r.price,'requestCount',count(*) over())
      from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
      join public.cards c on c.id=r.card_id
      where i.notice_id=p_notification.id and r.status='open' and r.expires_at>now()
        and not public.users_blocked(p_notification.user_id,r.buyer_id)
        and exists(select 1 from public.user_cards u where u.user_id=p_notification.user_id
          and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
          and public.market_request_copy_eligible(u))
      order by r.price desc,r.id limit 1
    ),'{"requestCount":0}'::jsonb)
    when p_notification.type in ('market_request_locked','market_request_unavailable') then (
      select jsonb_build_object(
        'cardName',min(c.nom),'karaAmount',sum(r.price),
        'refundCards',jsonb_agg(jsonb_build_object('name',c.nom,'amount',r.price) order by r.closed_at,r.id)
      ) from public.market_requests r join public.cards c on c.id=r.card_id
      where r.refund_notice_id=p_notification.id and r.buyer_id=p_notification.user_id and r.status='cancelled'
    )
    else '{}'::jsonb end
$$;

notify pgrst,'reload schema';
commit;

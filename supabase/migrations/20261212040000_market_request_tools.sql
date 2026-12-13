begin;
set local lock_timeout='5s';

alter table public.market_requests
  add column cancel_on_acquisition boolean not null default false,
  add column original_price integer,
  add column purchase_notice_id uuid;
create index request_purchase_notice on public.market_requests(purchase_notice_id) where purchase_notice_id is not null;
alter table public.market_request_preferences
  add column duplicates_only boolean not null default false,
  add column minimum_price integer not null default 10 check(minimum_price>=10);
alter table public.market_request_notification_limits add column notice_id uuid;
update public.market_request_notification_limits l set notice_id=(
  select n.id from public.notifications n join public.market_request_alert_items i on n.id=i.notice_id
  join public.market_requests r on r.id=i.request_id
  where n.user_id=l.user_id and r.card_id=l.card_id order by n.created_at desc limit 1
);

create function public.request_inventory_count(p_owner uuid,p_card uuid,p_rarity public.card_rarity,p_shiny boolean,p_evolved boolean)
returns integer language sql stable set search_path='' as $$
  select count(*)::int from public.user_cards u
  where (u.user_id,u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(p_owner,p_card,p_rarity,p_shiny,p_evolved)
$$;
revoke all on function public.request_inventory_count(uuid,uuid,public.card_rarity,boolean,boolean) from public,anon,authenticated,service_role;

-- A temporary hold hides an order, but only actual loss/locking of supply refunds it.
create function public.market_request_has_seller(p_buyer uuid,p_card uuid,p_rarity public.card_rarity,p_shiny boolean,p_evolved boolean)
returns boolean language sql stable set search_path='' as $$
  select exists(select 1 from public.user_cards u
    where u.user_id<>p_buyer and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(p_card,p_rarity,p_shiny,p_evolved)
      and not u.is_locked and public.market_request_copy_eligible(u)
      and public.wall_actor_visible(u.user_id) and not public.users_blocked(p_buyer,u.user_id))
$$;
revoke all on function public.market_request_has_seller(uuid,uuid,public.card_rarity,boolean,boolean) from public,anon,authenticated,service_role;

create function public.set_market_request_notifications(p_enabled boolean,p_duplicates boolean,p_minimum integer)
returns boolean language plpgsql security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_minimum<10 or p_minimum is null then raise exception 'INVALID_REQUEST'; end if;
  insert into public.market_request_preferences(user_id,enabled,duplicates_only,minimum_price)
  values(auth.uid(),p_enabled,p_duplicates,p_minimum)
  on conflict(user_id) do update set enabled=p_enabled,duplicates_only=p_duplicates,minimum_price=p_minimum;
  return p_enabled;
end $$;

-- Within the cooldown, update the existing notice silently. It must include
-- later bids too, including a better price by a different buyer.
create or replace function public.notify_market_request_sellers(p_ids uuid[]) returns void
language plpgsql set search_path='' as $$
declare
  recipient record;
  fresh uuid[];
  notice uuid;
  previous record;
begin
  if cardinality(p_ids)=0 then return; end if;
  for recipient in
    select u.user_id,array_agg(distinct r.id) ids
    from public.market_requests r join public.user_cards u
      on (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    left join public.market_request_preferences pref on pref.user_id=u.user_id
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and u.user_id<>r.buyer_id
      and r.status='open' and r.expires_at>clock_timestamp() and coalesce(pref.enabled,true)
      and public.market_request_copy_eligible(u) and r.price>=coalesce(pref.minimum_price,10)
      and (not coalesce(pref.duplicates_only,false) or public.request_inventory_count(u.user_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>1)
    group by u.user_id
    having public.wall_actor_visible(u.user_id) and not public.users_blocked(auth.uid(),u.user_id)
    order by u.user_id
  loop
    -- Different buyers may target the same seller concurrently.
    perform pg_advisory_xact_lock(hashtextextended('market-request-alert:'||recipient.user_id::text,0));
    -- Reuse the prior notification for this seller/card, including after it was read.
    for previous in
      select l.notice_id,array_agg(r.id) ids from public.market_requests r
      join public.market_request_notification_limits l on l.card_id=r.card_id and l.user_id=recipient.user_id
      join public.notifications n on n.id=l.notice_id and n.user_id=l.user_id
      where r.id=any(recipient.ids) and l.notified_at>clock_timestamp()-interval '24 hours'
      group by l.notice_id order by l.notice_id
    loop
      update public.notifications set reference_id=reference_id where id=previous.notice_id;
      if found then
        insert into public.market_request_alert_items(notice_id,request_id) select previous.notice_id,unnest(previous.ids) on conflict do nothing;
      end if;
    end loop;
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
      insert into public.market_request_alert_items(notice_id,request_id) select notice,unnest(fresh) on conflict do nothing;
      update public.market_request_notification_limits set notice_id=notice
        where user_id=recipient.user_id and card_id in (select card_id from public.market_requests where id=any(fresh));
    end if;
  end loop;
end $$;
revoke all on function public.notify_market_request_sellers(uuid[]) from public,anon,authenticated,service_role;

create or replace function public.reserve_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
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
   if (r.card_id,coalesce(r.original_price,r.price),r.rarity,r.is_shiny,r.is_evolved) is distinct from (p_card_id,p_price,variant,p_shiny,p_evolved) then raise exception 'REQUEST_RETRY_MISMATCH'; end if;
   request_id:=r.id; is_new:=false; return;
 end if;
 -- Serialize the supply check with removal of the last copy, including concurrent locks.
 perform pg_advisory_xact_lock_shared(hashtextextended('market-request-supply:'||p_card_id::text,0));
 if not public.market_request_has_seller(player,p_card_id,variant,p_shiny,p_evolved) then
   raise exception 'REQUEST_NO_UNLOCKED_COPY' using detail=p_card_id::text;
 end if;
 select * into r from public.market_requests where buyer_id=player and card_id=p_card_id and rarity=variant
   and is_shiny=p_shiny and is_evolved=p_evolved and status='open' for update;
 if found then
   if r.expires_at>clock_timestamp() then raise exception 'REQUEST_ALREADY_OPEN' using detail=p_card_id::text; end if;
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
  for item in select * from jsonb_to_recordset(p_requests) as x(card_id uuid,price integer,client_key uuid,shiny boolean,evolved boolean,rarity text,cancel_on_acquisition boolean,require_missing boolean)
    order by card_id,client_key loop
    select * into reservation from public.reserve_market_request(item.card_id,item.price,item.client_key,
      coalesce(item.shiny,false),coalesce(item.evolved,false),item.rarity);
    result:=array_append(result,reservation.request_id);
    if reservation.is_new then
      if item.cancel_on_acquisition then
        update public.market_requests r set cancel_on_acquisition=true
          where r.id=reservation.request_id and public.request_inventory_count(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)=0;
        if not found and item.require_missing then raise exception 'REQUEST_ALREADY_OWNED' using detail=item.card_id::text; end if;
      end if;
      fresh:=array_append(fresh,reservation.request_id);
    end if;
  end loop;
  perform public.notify_market_request_sellers(fresh);
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
  raise exception 'INVALID_REQUEST';
end $$;

create or replace function public.get_market_request_binder_cards_page(
  p_binder text,p_stable boolean default false,p_query text default '',
  p_category text default '',p_rarity text default '',p_missing boolean default false,
  p_offset integer default 0,p_limit integer default 24
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  categories text[]:=public.card_filter_values(p_category);
  rarities text[]:=public.card_filter_values(upper(coalesce(p_rarity,'')));
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if btrim(coalesce(p_binder,''))='' then raise exception 'INVALID_REQUEST'; end if;
  return (
    with links as materialized (
      select card_id,bool_or(counts_for_completion) as completion from (
        select card_id,counts_for_completion from public.catalogue_legacy_binder_links
          where not coalesce(p_stable,false) and franchise=p_binder
        union all
        select card_id,counts_for_completion from public.catalogue_binder_links
          where coalesce(p_stable,false) and binder_key=p_binder
      ) membership group by card_id
    ), terms as materialized (
      select term from regexp_split_to_table(lower(btrim(coalesce(p_query,''))),'[[:space:]]+') term where term<>''
    ), matching as materialized (
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,links.completion,
        (select r.price from public.market_requests r where r.buyer_id=auth.uid() and r.card_id=c.id
          and r.rarity=c.rarete_base and not r.is_shiny and not r.is_evolved and r.status='open' and r.expires_at>now()) as requested_price
      from public.cards c join links on links.card_id=c.id
      where (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and public.market_request_has_seller(auth.uid(),c.id,c.rarete_base,false,false)
        and (not coalesce(p_missing,false) or not exists(select 1 from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=c.id))
        and not exists(select 1 from terms where not (
          c.nom ilike '%'||terms.term||'%'
          or coalesce(c.franchise ilike '%'||terms.term||'%',false)
          or exists(select 1 from public.card_franchises f where f.card_id=c.id and f.franchise ilike '%'||terms.term||'%')
        ))
    ), page as (
      select * from matching order by completion desc,rarete_base desc,nom,id
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),60)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url,'requestedPrice',requested_price
    ) order by completion desc,rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching)) || case when exists(select 1 from matching where requested_price is not null) then jsonb_build_object('available',(select count(*) from matching where requested_price is null)) else '{}'::jsonb end
  );
end $$;

create or replace function public.get_market_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return jsonb_build_object(
    'auctions',(select count(*) from public.auctions a where a.status='active'
      and (a.card_snapshot is not null or exists(select 1 from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.id=a.card_instance_id))),
    'requests',(select count(*) from public.market_requests r where r.status='open' and r.expires_at>statement_timestamp()
      and public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved))
  );
end $$;

do $$
declare definition text;
begin
  select pg_get_constraintdef(oid) into strict definition from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute 'alter table public.notifications add constraint notifications_type_check check(type in (''market_request_obtained'') or ('
    ||substring(definition from 8 for char_length(definition)-8)||'))';
end $$;


-- A pack, trade, evolution or other transfer can complete the target before
-- the order fills. Wait for settlement so the order's own purchase wins.
create function public.cancel_acquired_requests() returns trigger
language plpgsql security definer set search_path='' as $$
declare r public.market_requests%rowtype; notice uuid;
begin
  select * into r from public.market_requests
    where buyer_id=new.user_id and card_id=new.card_id and rarity=new.rarity
      and is_shiny=new.is_shiny and is_evolved=new.is_evolved
      and status='open' and cancel_on_acquisition for update;
  if not found or public.request_inventory_count(new.user_id,new.card_id,new.rarity,new.is_shiny,new.is_evolved)=0
     or exists(select 1 from public.auctions where buy_request_id=r.id) then return null; end if;
  if r.expires_at<=clock_timestamp() then
    perform public.close_market_request(r.id,'expired');
    return null;
  end if;
  perform public.close_market_request(r.id,'cancelled');
  select id into notice from public.notifications where user_id=r.buyer_id and type='market_request_obtained'
    and created_at>clock_timestamp()-interval '1 hour' order by created_at desc limit 1 for update;
  if notice is null then
    insert into public.notifications(user_id,type,reference_id) values(r.buyer_id,'market_request_obtained',r.id) returning id into notice;
  else
    update public.notifications set reference_id=r.id where id=notice;
  end if;
  update public.market_requests set refund_notice_id=notice where id=r.id;
  return null;
end $$;
revoke all on function public.cancel_acquired_requests() from public,anon,authenticated,service_role;
create constraint trigger acquired_request_insert after insert on public.user_cards
  deferrable initially deferred for each row execute function public.cancel_acquired_requests();
create constraint trigger acquired_request_transfer after update of user_id,card_id,rarity,is_shiny,is_evolved on public.user_cards
  deferrable initially deferred for each row
  when ((old.user_id,old.card_id,old.rarity,old.is_shiny,old.is_evolved)
    is distinct from (new.user_id,new.card_id,new.rarity,new.is_shiny,new.is_evolved))
  execute function public.cancel_acquired_requests();

create or replace function public.fill_market_request(p_id uuid,p_copy_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; uc public.user_cards%rowtype; sale uuid; notice uuid; loadout jsonb;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 select * into r from public.market_requests where id=p_id;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 perform public.lock_market_request_accounts(array[player,r.buyer_id]);
 select * into r from public.market_requests where id=p_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 if r.buyer_id=player then raise exception 'REQUEST_SELF_SALE'; end if;
 if r.status='filled' then
   select id into sale from public.auctions where buy_request_id=r.id and seller_id=player and card_instance_id=p_copy_id;
   if sale is not null then return jsonb_build_object('status','filled','saleId',sale); end if;
 end if;
 if r.status<>'open' then raise exception 'REQUEST_CLOSED'; end if;
 perform 1 from public.user_profiles where user_id in(player,r.buyer_id) order by user_id for update;
 perform public.assert_player_not_banned(r.buyer_id);
 select * into uc from public.user_cards where id=p_copy_id for update;
 if r.expires_at<=clock_timestamp() then
   perform public.close_market_request(r.id,'expired'); return jsonb_build_object('status','expired');
 end if;
 if not found or uc.user_id is distinct from player then raise exception 'CARD_NOT_OWNED'; end if;
 if (uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved) is distinct from (r.card_id,r.rarity,r.is_shiny,r.is_evolved) then raise exception 'REQUEST_WRONG_CARD'; end if;
 if public.users_blocked(player,r.buyer_id) then raise exception 'REQUEST_COPY_UNAVAILABLE'; end if;
 if r.cancel_on_acquisition and public.request_inventory_count(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>0 then raise exception 'REQUEST_CLOSED'; end if;
 if not public.market_request_copy_eligible(uc) then raise exception 'REQUEST_COPY_UNAVAILABLE'; end if;
 select coalesce(jsonb_object_agg(kind,cosmetic_id),'{}'::jsonb) into loadout from public.card_cosmetic_equipment where card_id=uc.id and user_id=player;
 -- Current market settlement credits the full price: no new fee policy.
 insert into public.auctions(card_instance_id,seller_id,buyer_id,starting_price,current_price,duration_minutes,ends_at,status,buy_request_id,cosmetic_loadout,card_snapshot)
 select uc.id,player,r.buyer_id,r.price,r.price,60,clock_timestamp(),'active',r.id,loadout,
   jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,'rarity',uc.rarity,'image',c.image_url,'catalogueImage',c.image_url,'shiny',uc.is_shiny,'isEvolved',uc.is_evolved)
 from public.cards c where c.id=r.card_id returning id into sale;
 -- This uncommitted transition runs the existing sold notifications, progress and anti-cheat triggers.
 if r.expires_at<=clock_timestamp() then raise exception 'REQUEST_CLOSED'; end if;
 update public.auctions set status='sold' where id=sale;
 update public.user_cards set user_id=r.buyer_id,folder_id=null,is_first_owner=false,date_obtention=clock_timestamp(),custom_image_url=null where id=uc.id;
 perform public.transfer_auction_card_cosmetics(uc.id,player,r.buyer_id,loadout);
 perform public.credit_karas(player,r.price);
 update public.market_requests set status='filled',closed_at=clock_timestamp() where id=r.id;
 -- The buyer wallet lock serializes purchases for a shared hourly receipt.
 select n.id into notice from public.notifications n
   where n.user_id=r.buyer_id and n.type='auction_won' and n.created_at>clock_timestamp()-interval '1 hour'
   and exists(select 1 from public.market_requests m where m.purchase_notice_id=n.id and m.buyer_id=r.buyer_id)
   order by n.created_at desc limit 1 for update;
 if notice is null then
   insert into public.notifications(user_id,type,reference_id) values(r.buyer_id,'auction_won',sale) returning id into notice;
 else
   update public.notifications set reference_id=sale where id=notice;
 end if;
 update public.market_requests set purchase_notice_id=notice where id=r.id;
 return jsonb_build_object('status','filled','saleId',sale);
end $$;


-- Exact ids and quoted prices are mandatory. Never fall back to another copy.
create function public.sell_request_copies(p_sales jsonb,p_allow_last boolean default false) returns integer
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); item record; result jsonb; n int; buyers uuid[];
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  n:=jsonb_array_length(p_sales);
  if n is null or n not between 1 and 1000 or
     (select count(distinct id)<>n or count(distinct copy_id)<>n from jsonb_to_recordset(p_sales) as s(id uuid,copy_id uuid)) then raise exception 'INVALID_REQUEST'; end if;
  select array_agg(distinct buyer_id) into buyers from public.market_requests
    where id in(select id from jsonb_to_recordset(p_sales) as s(id uuid));
  perform public.lock_market_request_accounts(array_append(buyers,player));
  perform 1 from public.market_requests where id in(select id from jsonb_to_recordset(p_sales) as s(id uuid)) order by id for update;
  if not found or (select count(*) from public.market_requests where id in(select id from jsonb_to_recordset(p_sales) as s(id uuid)))<>n then raise exception 'REQUEST_NOT_FOUND'; end if;
  perform 1 from public.user_profiles where user_id=player or user_id=any(buyers) order by user_id for update;
  -- Lock every owned copy of each selected edition before counting duplicates.
  -- This also serializes with a transfer that removes a different copy.
  perform 1 from public.user_cards uc where uc.user_id=player and exists(
    select 1 from jsonb_to_recordset(p_sales) as s(id uuid) join public.market_requests r on r.id=s.id
    where (uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
  ) order by uc.id for update;
  for item in
    select r.*,s.copy_id,s.price as quote from jsonb_to_recordset(p_sales) as s(id uuid,copy_id uuid,price int)
      join public.market_requests r on r.id=s.id order by r.id
  loop
    if item.price is distinct from item.quote then raise exception 'REQUEST_PRICE_CHANGED'; end if;
    if item.status='open' and (n>1 or p_allow_last is not true)
       and public.request_inventory_count(player,item.card_id,item.rarity,item.is_shiny,item.is_evolved)<2 then
      raise exception 'REQUEST_LAST_COPY';
    end if;
    result:=public.fill_market_request(item.id,item.copy_id);
    if result->>'status'<>'filled' then raise exception 'REQUEST_CLOSED'; end if;
  end loop;
  return n;
end $$;

-- Selection is a quote. Reject a stale lot instead of applying a different debit.
create function public.manage_market_requests(p_action text,p_items jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); item record; n int; delta bigint; changed uuid[]; renew jsonb;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  n:=jsonb_array_length(p_items);
  if n is null or n not between 1 and 1000 or p_action is null or p_action not in('cancel','edit','renew')
    or (select count(distinct id) from jsonb_to_recordset(p_items) as x(id uuid))<>n then raise exception 'INVALID_REQUEST'; end if;
  perform public.lock_market_request_accounts(array[player]);
  perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||player::text,0));
  perform 1 from public.market_requests r where r.buyer_id=player and r.id in(select id from jsonb_to_recordset(p_items) as x(id uuid)) order by r.id for update;
  get diagnostics delta=row_count;
  if delta<>n then raise exception 'REQUEST_NOT_OWNER'; end if;
  if exists(select 1 from jsonb_to_recordset(p_items) as x(id uuid,price integer) join public.market_requests r using(id)
    where x.price is distinct from r.price) then raise exception 'REQUEST_PRICE_CHANGED'; end if;
  if p_action='renew' then
    if exists(select 1 from jsonb_to_recordset(p_items) as x(id uuid) join public.market_requests r using(id)
      where r.status<>'expired' and not (r.status='open' and r.expires_at<=clock_timestamp())) then raise exception 'REQUEST_CLOSED'; end if;
    select jsonb_agg(jsonb_build_object('card_id',card_id,'price',price,'rarity',rarity,'shiny',is_shiny,
      'evolved',is_evolved,'client_key',x.key,'cancel_on_acquisition',r.cancel_on_acquisition,'require_missing',r.cancel_on_acquisition))
      into renew from jsonb_to_recordset(p_items) as x(id uuid,key uuid) join public.market_requests r using(id);
    perform public.create_market_requests(renew);
  elsif p_action='cancel' then
    for item in select r.* from jsonb_to_recordset(p_items) as x(id uuid) join public.market_requests r using(id) order by id loop
      if item.status<>'open' then raise exception 'REQUEST_CLOSED'; end if;
      perform public.cancel_market_request(item.id);
    end loop;
  else
    if exists(select 1 from jsonb_to_recordset(p_items) as x(id uuid,next_price int) join public.market_requests r using(id)
      where r.status<>'open' or r.expires_at<=clock_timestamp() or x.next_price is null or x.next_price<10) then raise exception 'INVALID_REQUEST'; end if;
    select sum(x.next_price-r.price),array_agg(r.id) filter(where x.next_price>r.price) into delta,changed
      from jsonb_to_recordset(p_items) as x(id uuid,next_price int) join public.market_requests r using(id);
    if delta>2147483647 then raise exception 'INSUFFICIENT_KARAS'; end if;
    if delta>0 then perform public.debit_karas(player,delta::int);
    elsif delta<0 then perform public.credit_karas(player,(-delta)::int); end if;
    update public.market_requests r set price=x.next_price,original_price=coalesce(r.original_price,r.price)
      from jsonb_to_recordset(p_items) as x(id uuid,next_price int) where r.id=x.id;
    if changed is not null then perform public.notify_market_request_sellers(changed); end if;
  end if;
  return n;
end $$;
create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then (
      with offers as (
        select r.id,r.card_id,r.rarity,r.is_shiny,r.is_evolved,r.price,count(*) over() as total
        from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
        where i.notice_id=p_notification.id and r.status='open' and r.expires_at>now()
          and not public.users_blocked(p_notification.user_id,r.buyer_id)
          and exists(select 1 from public.user_cards u where u.user_id=p_notification.user_id
            and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
            and public.market_request_copy_eligible(u))
          and not exists(select 1 from public.market_request_preferences pref where pref.user_id=p_notification.user_id
            and (r.price<pref.minimum_price or (pref.duplicates_only and public.request_inventory_count(pref.user_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)<2)))
        order by r.price desc,r.id limit 4
      )
      select jsonb_build_object(
        'requestCount',coalesce(max(o.total),0),
        'cardName',(array_agg(c.nom order by o.price desc,o.id))[1],
        'karaAmount',max(o.price),
        'requestCards',coalesce(jsonb_agg(jsonb_build_object(
          'name',c.nom,'image',c.image_url,'rarity',o.rarity,'shiny',o.is_shiny,'isEvolved',o.is_evolved
        ) order by o.price desc,o.id),'[]'::jsonb)
      ) from offers o join public.cards c on c.id=o.card_id
    )
    when p_notification.type='auction_won' then coalesce((
      select jsonb_build_object('purchaseCount',count(*),'karaAmount',sum(r.price))
      from public.market_requests r where r.purchase_notice_id=p_notification.id and r.buyer_id=p_notification.user_id
      having count(*)>1
    ),'{}'::jsonb)
    when p_notification.type in ('market_request_locked','market_request_unavailable','market_request_obtained') then (
      select jsonb_build_object(
        'cardName',min(c.nom),'karaAmount',sum(r.price),
        'refundCards',jsonb_agg(jsonb_build_object('name',c.nom,'amount',r.price) order by r.closed_at,r.id)
      ) from public.market_requests r join public.cards c on c.id=r.card_id
      where r.refund_notice_id=p_notification.id and r.buyer_id=p_notification.user_id and r.status='cancelled'
    )
    else '{}'::jsonb end
$$;


-- Prices are public settlement amounts only. Do not mix editions or event sales.
create index market_request_price_history on public.auctions((card_snapshot->>'id'),ends_at desc)
 where status='sold' and not is_mystery and not is_black_market;
create function public.market_card_sales(p_card uuid,p_rarity text,p_shiny boolean,p_evolved boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('amount',current_price,'date',sold_at,'request',is_request) order by sold_at desc),'[]'::jsonb)
    from (select current_price,ends_at sold_at,buy_request_id is not null is_request from public.auctions
      where status='sold' and not is_mystery and not is_black_market and card_snapshot->>'id'=p_card::text
      and card_snapshot->>'rarity'=p_rarity and coalesce(card_snapshot->>'shiny','false')=p_shiny::text
      and coalesce(card_snapshot->>'isEvolved','false')=p_evolved::text
      order by ends_at desc limit 10) sales);
end $$;

create function public.browse_market_requests(p_options jsonb,p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc',p_notice uuid default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare
 player uuid:=auth.uid();
 grouped boolean:=not p_mine and coalesce((p_options->>'grouped')::boolean,false);
 duplicates boolean:=coalesce((p_options->>'duplicates')::boolean,false);
 state text:=coalesce(p_options->>'status','');
 binder text:=nullif(p_options->>'binder','');
 result jsonb;
 summary jsonb;
 categories jsonb;
 pref public.market_request_preferences%rowtype;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_sort is null or p_sort not in ('desc','asc','end') then raise exception 'INVALID_MARKET_FILTER'; end if;
 select * into pref from public.market_request_preferences where user_id=player;
 if p_mine then
   select jsonb_build_object('reserved',coalesce(sum(price) filter(where status='open'),0),
     'open',count(*) filter(where status='open' and expires_at>now()),'filled',count(*) filter(where status='filled'),
     'expired',count(*) filter(where status='expired' or (status='open' and expires_at<=now())),
     'cancelled',count(*) filter(where status='cancelled'))
     into summary from public.market_requests where buyer_id=player;
 end if;
 with visible as materialized (
   select r.*,c.nom,c.franchise,c.image_url,c.categorie,
     case when r.status='open' and r.expires_at<=now() then 'expired' else r.status end effective
   from public.market_requests r join public.cards c on c.id=r.card_id
   where (case when p_mine then r.buyer_id=player else
      r.status='open' and r.expires_at>now() and not public.users_blocked(player,r.buyer_id)
      and public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved) end)
     and (p_notice is null or (not p_mine and r.buyer_id<>player and r.price>=coalesce(pref.minimum_price,10)
       and (not coalesce(pref.duplicates_only,false) or public.request_inventory_count(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>1)
       and exists(select 1 from public.market_request_alert_items i join public.notifications n on n.id=i.notice_id
         where i.notice_id=p_notice and n.user_id=player and n.type='market_request_open' and i.request_id=r.id)))
 ), ranked as (
   select r.*,count(*) over w as demand,row_number() over (w order by price desc,created_at,id) as pos
   from visible r
   where (p_card_id is null or card_id=p_card_id) and (coalesce(p_query,'')='' or nom ilike '%'||left(p_query,200)||'%')
     and (p_shiny is null or is_shiny=p_shiny) and (p_evolved is null or is_evolved=p_evolved)
     and (coalesce(p_rarity,'')='' or rarity::text=any(public.card_filter_values(upper(p_rarity))))
     and (coalesce(p_category,'')='' or categorie=p_category)
     and (state='' or effective=state)
     and (binder is null or case when (p_options->>'stable')::boolean then
        exists(select 1 from public.catalogue_binder_links b where b.binder_key=binder and b.card_id=r.card_id)
        else exists(select 1 from public.catalogue_legacy_binder_links b where b.franchise=binder and b.card_id=r.card_id) end)
     and (not duplicates or (buyer_id<>player and public.request_inventory_count(player,card_id,rarity,is_shiny,is_evolved)>1))
     and ((not p_owned and p_notice is null and not duplicates) or exists(select 1 from public.user_cards uc
       where (uc.user_id,uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved)=(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
         and public.market_request_copy_eligible(uc)))
   window w as (partition by card_id,rarity,is_shiny,is_evolved)
 ), page as (
   select * from ranked where not grouped or pos=1
   order by case when p_sort='asc' then price end,case when p_sort='desc' then -price end,case when p_sort='end' then expires_at end,price desc,created_at,id
   limit least(100,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 )
 select (select jsonb_agg(distinct categorie order by categorie) from visible),
   (select jsonb_agg(jsonb_build_object(
     'id',r.id,'buyerId',r.buyer_id,'buyer',jsonb_build_object('pseudo',p.pseudo,'avatarUrl',p.avatar_url,'profileStyle',public.billing_profile_cosmetics(r.buyer_id)),
     'price',r.price,'net',r.price,'demand',r.demand,'status',r.effective,'refundPending',r.status<>r.effective,
     'paused',p_mine and r.effective='open' and not public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved),
     'renewable',case when p_mine and r.effective='expired' then
        public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
        and (not r.cancel_on_acquisition or public.request_inventory_count(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)=0)
        and not exists(select 1 from public.market_requests newer where
          (newer.buyer_id,newer.card_id,newer.rarity,newer.is_shiny,newer.is_evolved)=(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
          and (newer.created_at,newer.id)>(r.created_at,r.id))
        else false end,
     'cancelOnAcquisition',r.cancel_on_acquisition,
     'expiresAt',r.expires_at,'createdAt',r.created_at,'mine',r.buyer_id=player,
     'saleId',(select id from public.auctions where buy_request_id=r.id),
     'card',jsonb_build_object('id',r.card_id,'name',r.nom,'category',r.categorie,'anime',r.franchise,'rarity',r.rarity,'image',r.image_url,'shiny',r.is_shiny,'isEvolved',r.is_evolved),
     'ownedCount',public.request_inventory_count(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved),
     'copies',(select coalesce(jsonb_agg(jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention) order by uc.date_obtention,uc.id),'[]'::jsonb)
       from public.user_cards uc where (uc.user_id,uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved)=(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
       and public.market_request_copy_eligible(uc)))
     order by case when p_sort='asc' then r.price end,case when p_sort='desc' then -r.price end,case when p_sort='end' then r.expires_at end,r.price desc,r.created_at,r.id)
    from page r join public.user_profiles p on p.user_id=r.buyer_id)
 into categories,result;
 return jsonb_build_object('items',coalesce(result,'[]'::jsonb),'categories',coalesce(categories,'[]'::jsonb),
   'notificationsEnabled',coalesce(pref.enabled,true),'duplicatesOnly',coalesce(pref.duplicates_only,false),'minimumPrice',coalesce(pref.minimum_price,10),'summary',summary);
end $$;

create or replace function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc',p_notice uuid default null) returns jsonb
language sql volatile security definer set search_path='' as $$
  select public.browse_market_requests('{}'::jsonb,p_query,p_owned,p_mine,p_card_id,p_limit,p_offset,p_shiny,p_evolved,p_rarity,p_category,p_sort,p_notice)
$$;
revoke all on function public.browse_market_requests(jsonb, text, boolean, boolean, uuid, integer, integer, boolean, boolean, text, text, text, uuid) from public,anon,authenticated,service_role;
grant execute on function public.browse_market_requests(jsonb, text, boolean, boolean, uuid, integer, integer, boolean, boolean, text, text, text, uuid) to authenticated;
revoke all on function public.manage_market_requests(text, jsonb) from public,anon,authenticated,service_role;
grant execute on function public.manage_market_requests(text, jsonb) to authenticated;
revoke all on function public.sell_request_copies(jsonb, boolean) from public,anon,authenticated,service_role;
grant execute on function public.sell_request_copies(jsonb, boolean) to authenticated;
revoke all on function public.market_card_sales(uuid, text, boolean, boolean) from public,anon,authenticated,service_role;
grant execute on function public.market_card_sales(uuid, text, boolean, boolean) to authenticated;
revoke all on function public.set_market_request_notifications(boolean, boolean, integer) from public,anon,authenticated,service_role;
grant execute on function public.set_market_request_notifications(boolean, boolean, integer) to authenticated;
notify pgrst,'reload schema';
commit;

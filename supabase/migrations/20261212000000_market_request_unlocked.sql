begin;
set local lock_timeout = '5s';

-- Only the existence of another owner's unlocked exact edition is relevant here.
-- Sale-time holds and auction/trade checks still run in market_request_copy_eligible.
create function public.market_request_has_unlocked_copy(
  p_buyer uuid, p_card uuid, p_rarity public.card_rarity, p_shiny boolean, p_evolved boolean
) returns boolean language sql stable set search_path='' as $$
  select exists (
    select 1 from public.user_cards u
    where u.card_id=p_card and u.user_id<>p_buyer and not u.is_locked
      and u.rarity=p_rarity and u.is_shiny=p_shiny and u.is_evolved=p_evolved
  )
$$;
revoke all on function public.market_request_has_unlocked_copy(uuid,uuid,public.card_rarity,boolean,boolean)
  from public,anon,authenticated,service_role;

create or replace function public.create_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; card public.cards%rowtype; result uuid; owner_id uuid; variant public.card_rarity;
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
   return r.id;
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
 returning id into result;
 if result is null then raise exception 'REQUEST_CONFIG_MISSING'; end if;
 for owner_id in select distinct uc.user_id from public.user_cards uc join public.market_request_preferences pref on pref.user_id=uc.user_id and pref.enabled
   where uc.user_id<>player and uc.card_id=p_card_id and uc.rarity=variant and uc.is_shiny=p_shiny and uc.is_evolved=p_evolved
     and public.market_request_copy_eligible(uc) and public.wall_actor_visible(uc.user_id)
     and not public.users_blocked(player,uc.user_id) order by uc.user_id loop
   insert into public.market_request_notification_limits(user_id,card_id,notified_at) values(owner_id,p_card_id,clock_timestamp())
   on conflict(user_id,card_id) do update set notified_at=excluded.notified_at
     where market_request_notification_limits.notified_at<=clock_timestamp()-interval '24 hours';
   if found then insert into public.notifications(user_id,type,reference_id) values(owner_id,'market_request_open',result) on conflict do nothing; end if;
 end loop;
 return result;
end $$;

create or replace function public.create_market_requests(p_requests jsonb) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare item record; result uuid[] := '{}';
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
    result := array_append(result,public.create_market_request(item.card_id,item.price,item.client_key,
      coalesce(item.shiny,false),coalesce(item.evolved,false),item.rarity));
  end loop;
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
      select c.id,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,links.completion
      from public.cards c join links on links.card_id=c.id
      where (cardinality(categories)=0 or c.categorie=any(categories))
        and (cardinality(rarities)=0 or c.rarete_base::text=any(rarities))
        and public.market_request_has_unlocked_copy(auth.uid(),c.id,c.rarete_base,false,false)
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
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url
    ) order by completion desc,rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching))
  );
end $$;

-- Keep legacy orders accessible to their buyer without publishing unavailable editions.
create or replace function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc') returns jsonb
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
   and (p_card_id is null or c.id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
   and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved) and (coalesce(p_rarity,'')='' or r.rarity::text=any(public.card_filter_values(upper(p_rarity))))
   and (coalesce(p_category,'')='' or c.categorie=p_category)
   and (not p_owned or exists(select 1 from public.user_cards uc where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc)))
 order by case when p_sort='asc' then r.price end,case when p_sort='desc' then -r.price end,case when p_sort='end' then r.expires_at end,r.price desc,r.created_at,r.id limit least(100,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 ) page;
 return jsonb_build_object('items',result,'categories',coalesce((select jsonb_agg(category order by category) from (select distinct c.categorie category from public.market_requests r join public.cards c on c.id=r.card_id where (not p_mine or r.buyer_id=player) and (p_mine or (r.status='open' and r.expires_at>clock_timestamp() and public.market_request_has_unlocked_copy(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)))) categories),'[]'::jsonb),'notificationsEnabled',coalesce((select enabled from public.market_request_preferences where user_id=player),false));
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
      and public.market_request_has_unlocked_copy(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved))
  );
end $$;

do $$
declare definition text;
begin
  select pg_get_constraintdef(oid) into strict definition from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute 'alter table public.notifications add constraint notifications_type_check check(type in (''market_request_locked'',''market_request_unavailable'') or ('
    ||substring(definition from 8 for char_length(definition)-8)||'))';
end $$;

create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case when p_notification.type in ('market_request_open','market_request_locked','market_request_unavailable')
    then coalesce((
      select jsonb_build_object('cardName',c.nom,'karaAmount',r.price)
      from public.market_requests r join public.cards c on c.id=r.card_id
      where r.id=p_notification.reference_id
        and (p_notification.type='market_request_open' or r.buyer_id=p_notification.user_id)
    ),'{}'::jsonb) else '{}'::jsonb end
$$;

create function public.refund_unavailable_market_requests() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  r public.market_requests%rowtype;
  reason text := 'market_request_unavailable';
begin
  if tg_op='UPDATE' and new.is_locked then reason:='market_request_locked'; end if;
  -- After waiting, the following statement takes a fresh snapshot of other owners.
  perform pg_advisory_xact_lock(hashtextextended('market-request-supply:'||old.card_id::text,0));
  for r in
    select m.* from public.market_requests m
    where m.status='open' and m.card_id=old.card_id and m.buyer_id<>old.user_id
      and m.rarity=old.rarity and m.is_shiny=old.is_shiny and m.is_evolved=old.is_evolved
      and not public.market_request_has_unlocked_copy(m.buyer_id,m.card_id,m.rarity,m.is_shiny,m.is_evolved)
    order by m.buyer_id,m.id for update
  loop
    if r.expires_at<=clock_timestamp() then
      perform public.close_market_request(r.id,'expired');
    else
      perform public.close_market_request(r.id,'cancelled');
      insert into public.notifications(user_id,type,reference_id) values(r.buyer_id,reason,r.id);
    end if;
  end loop;
  return null;
end $$;
revoke all on function public.refund_unavailable_market_requests() from public,anon,authenticated,service_role;

create trigger market_request_last_lock after update of is_locked on public.user_cards
  for each row when (not old.is_locked and new.is_locked)
  execute function public.refund_unavailable_market_requests();

-- A transfer can itself be the successful fill. Wait for the final ownership and
-- request status before handling transfers, evolution or deletion of a last copy.
create constraint trigger market_request_transfer after update of user_id,card_id,rarity,is_shiny,is_evolved on public.user_cards
  deferrable initially deferred for each row
  when (not old.is_locked and not new.is_locked and
        (old.user_id,old.card_id,old.rarity,old.is_shiny,old.is_evolved)
        is distinct from (new.user_id,new.card_id,new.rarity,new.is_shiny,new.is_evolved))
  execute function public.refund_unavailable_market_requests();
create constraint trigger market_request_removal after delete on public.user_cards
  deferrable initially deferred for each row when (not old.is_locked)
  execute function public.refund_unavailable_market_requests();

notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout='5s';

alter table public.market_request_preferences
  add column alert_rarities text[] not null default '{}',
  add column excluded_licenses text[] not null default '{}',
  add column best_only boolean not null default false,
  add column notify_outbid boolean not null default false;

create index if not exists market_request_supply_lookup on public.user_cards(card_id,rarity,is_shiny,is_evolved,user_id) where not is_locked;
create index if not exists market_request_active_quotes on public.market_requests(card_id,rarity,is_shiny,is_evolved,price desc,created_at,id) where status='open';

create function public.set_market_request_notifications(p_enabled boolean,p_duplicates boolean,p_minimum integer,p_filters jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  rarities text[]:=array(select distinct jsonb_array_elements_text(p_filters->'rarities'));
  excluded text[]:=array(select distinct btrim(jsonb_array_elements_text(p_filters->'excluded')));
begin
  if not (rarities <@ array['C','R','SR','SSR','LR']) or cardinality(excluded)>100
    or exists(select 1 from unnest(excluded) x where length(x) not between 1 and 250 or x is null)
    then raise exception 'INVALID_REQUEST'; end if;
  perform public.set_market_request_notifications(p_enabled,p_duplicates,p_minimum);
  update public.market_request_preferences set alert_rarities=rarities,excluded_licenses=excluded,
    best_only=coalesce((p_filters->>'bestOnly')::boolean,false),notify_outbid=coalesce((p_filters->>'outbid')::boolean,false)
    where user_id=auth.uid();
  return p_enabled;
end $$;
revoke all on function public.set_market_request_notifications(boolean,boolean,integer,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.set_market_request_notifications(boolean,boolean,integer,jsonb) to authenticated;

-- The same visibility rules apply to live alerts, previews and their deep links.
create function public.request_alert_matches(p_player uuid,r public.market_requests)
returns boolean language sql stable set search_path='' as $$
  select not exists(select 1 from public.market_request_preferences pref where pref.user_id=p_player and (
    (cardinality(pref.alert_rarities)>0 and r.rarity::text<>all(pref.alert_rarities))
    or (cardinality(pref.excluded_licenses)>0 and exists(
      select 1 from unnest(pref.excluded_licenses) x where
        exists(select 1 from public.cards c where c.id=r.card_id and lower(c.franchise)=lower(x))
        or exists(select 1 from public.card_franchises f where f.card_id=r.card_id and lower(f.franchise)=lower(x))))
    or (pref.best_only and exists(select 1 from public.market_requests b where
      (b.card_id,b.rarity,b.is_shiny,b.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
      and b.status='open' and b.expires_at>now() and b.buyer_id<>p_player
      and (b.price>r.price or (b.price=r.price and (b.created_at,b.id)<(r.created_at,r.id)))
      and not public.users_blocked(p_player,b.buyer_id)))
  ))
$$;
revoke all on function public.request_alert_matches(uuid,public.market_requests) from public,anon,authenticated,service_role;

create function public.request_competing_price(p_player uuid,p_card uuid,p_rarity public.card_rarity,p_shiny boolean,p_evolved boolean)
returns integer language sql stable set search_path='' as $$
  select r.price from public.market_requests r where
    (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(p_card,p_rarity,p_shiny,p_evolved)
    and r.status='open' and r.expires_at>now() and r.buyer_id<>p_player
    and not public.users_blocked(p_player,r.buyer_id)
    and public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    order by r.price desc limit 1
$$;
revoke all on function public.request_competing_price(uuid,uuid,public.card_rarity,boolean,boolean) from public,anon,authenticated,service_role;

-- Validate a whole draft in one trip. Preserve idempotent retries after a lost response.
create function public.market_request_quotes(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if jsonb_array_length(p_items) not between 1 and 1000 then raise exception 'INVALID_REQUEST'; end if;
  return (select jsonb_object_agg(x.key,jsonb_build_object(
    'best',public.request_competing_price(player,x.id,x.rarity,x.shiny,x.evolved),
    'issue',case
      when exists(select 1 from public.market_requests r where r.buyer_id=player and r.client_key=x.key) then null
      when exists(select 1 from public.market_requests r where r.buyer_id=player and
        (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(x.id,x.rarity,x.shiny,x.evolved)
        and r.status='open' and r.expires_at>now()) then 'REQUEST_ALREADY_OPEN'
      when x.missing and public.request_inventory_count(player,x.id,x.rarity,x.shiny,x.evolved)>0 then 'REQUEST_ALREADY_OWNED'
      when not public.market_request_has_seller(player,x.id,x.rarity,x.shiny,x.evolved) then 'REQUEST_NO_UNLOCKED_COPY'
    end))
    from jsonb_to_recordset(p_items) x(key uuid,id uuid,rarity public.card_rarity,shiny boolean,evolved boolean,missing boolean));
end $$;
revoke all on function public.market_request_quotes(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.market_request_quotes(jsonb) to authenticated;
do $$
declare definition text;
begin
  select pg_get_constraintdef(oid) into strict definition from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute 'alter table public.notifications add constraint notifications_type_check check(type in (''market_request_outbid'') or ('
    ||substring(definition from 8 for char_length(definition)-8)||'))';
end $$;

create index request_outbid_recent on public.notifications(user_id,created_at desc) where type='market_request_outbid';
create or replace function public.notify_market_request_sellers(p_ids uuid[]) returns void
language plpgsql set search_path='' as $$
declare
  recipient record;
  fresh uuid[];
  notice uuid;
  previous record;
begin
  if cardinality(p_ids)=0 then return; end if;

  -- One inbox entry per buyer per hour, even when hundreds of cards are requested together.
  insert into public.notifications(user_id,type,reference_id)
  select distinct on (b.buyer_id) b.buyer_id,'market_request_outbid',b.id
    from public.market_requests r join public.market_requests b
      on (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(b.card_id,b.rarity,b.is_shiny,b.is_evolved)
    join public.market_request_preferences p on p.user_id=b.buyer_id and p.notify_outbid
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and b.buyer_id<>r.buyer_id
      and b.status='open' and b.expires_at>now() and b.price<r.price
      and not public.users_blocked(b.buyer_id,r.buyer_id)
      and not exists(select 1 from public.notifications n where n.user_id=b.buyer_id
        and n.type='market_request_outbid' and n.created_at>now()-interval '1 hour')
      and public.request_competing_price(b.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)=r.price
    order by b.buyer_id,r.price desc,b.id on conflict do nothing;
  for recipient in
    select u.user_id,array_agg(distinct r.id) ids
    from public.market_requests r join public.user_cards u
      on (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    left join public.market_request_preferences pref on pref.user_id=u.user_id
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and u.user_id<>r.buyer_id
      and r.status='open' and r.expires_at>clock_timestamp() and coalesce(pref.enabled,true) and public.request_alert_matches(u.user_id,r)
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
create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then (
      with offers as (
        select r.id,r.card_id,r.rarity,r.is_shiny,r.is_evolved,r.price,count(*) over() as total
        from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
        where i.notice_id=p_notification.id and r.status='open' and r.expires_at>now()
          and not public.users_blocked(p_notification.user_id,r.buyer_id) and public.request_alert_matches(p_notification.user_id,r)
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
      offset greatest(coalesce(p_offset,0),0) limit least(greatest(coalesce(p_limit,24),1),1000)
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',id,'name',nom,'category',categorie,'anime',franchise,'rarity',rarete_base,'image',image_url,'requestedPrice',requested_price,'ownedCount',(select count(*) from public.user_cards uc where uc.user_id=auth.uid() and uc.card_id=page.id)
    ) order by completion desc,rarete_base desc,nom,id) from page),'[]'::jsonb),'total',(select count(*) from matching)) || case when exists(select 1 from matching where requested_price is not null) then jsonb_build_object('available',(select count(*) from matching where requested_price is null)) else '{}'::jsonb end
  );
end $$;
create or replace function public.browse_market_requests(p_options jsonb,p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc',p_notice uuid default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare
 player uuid:=auth.uid();
 grouped boolean:=not p_mine and coalesce((p_options->>'grouped')::boolean,false);
 duplicates boolean:=coalesce((p_options->>'duplicates')::boolean,false);
 state text:=coalesce(p_options->>'status','');
 binder text:=nullif(p_options->>'binder','');
 selected_ids uuid[]:=case when p_options ? 'ids' then array(select jsonb_array_elements_text(p_options->'ids')::uuid) end;
 bulk boolean:=coalesce((p_options->>'bulk')::boolean,false);
 result jsonb;
 summary jsonb;
 categories jsonb;
 opportunities jsonb;
 pref public.market_request_preferences%rowtype;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_sort is null or p_sort not in ('desc','asc','end') then raise exception 'INVALID_MARKET_FILTER'; end if;
 select * into pref from public.market_request_preferences where user_id=player;
 if cardinality(selected_ids)>1000 then raise exception 'INVALID_REQUEST'; end if;
 if p_mine then
   select jsonb_build_object('byRarity',(select jsonb_object_agg(variant,amount) from (
        select rarity as variant,sum(price) amount from public.market_requests where status='open' and buyer_id=player group by rarity) totals),
      'reserved',coalesce(sum(price) filter(where status='open'),0),
     'open',count(*) filter(where status='open' and expires_at>now()),'filled',count(*) filter(where status='filled'),
     'expired',count(*) filter(where status='expired' or (status='open' and expires_at<=now())),
     'cancelled',count(*) filter(where status='cancelled'))
     into summary from public.market_requests where buyer_id=player;
 end if;
 -- Keep the legacy all-category list for initial and unfiltered loads.
 -- On searches, reuse the client's categories and narrow the candidates first.
 with candidates as materialized (
   select r.*,c.nom,c.franchise,c.image_url,c.categorie,
     case when r.status='open' and r.expires_at<=now() then 'expired' else r.status end effective
   from public.market_requests r join public.cards c on c.id=r.card_id
   where (case when p_mine then r.buyer_id=player else r.status='open' and r.expires_at>now() end)
     and (selected_ids is null or r.id=any(selected_ids))
     and (not coalesce((p_options->>'skipCategories')::boolean,false) or (
       (p_card_id is null or r.card_id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
       and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved)
       and (coalesce(p_rarity,'')='' or r.rarity::text=any(public.card_filter_values(upper(p_rarity))))
       and (coalesce(p_category,'')='' or c.categorie=p_category)))
 ), visible as materialized (
   select r.* from candidates r
   where (case when p_mine then true else
      r.status='open' and r.expires_at>now() and not public.users_blocked(player,r.buyer_id)
      and public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved) end)
     and (p_notice is null or (not p_mine and r.buyer_id<>player and r.price>=coalesce(pref.minimum_price,10)
       and (not coalesce(pref.duplicates_only,false) or public.request_inventory_count(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>1)
       and public.request_alert_matches(player,(select mr from public.market_requests mr where mr.id=r.id))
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
   limit least(case when bulk then 1000 else 100 end,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 )
 select (select jsonb_agg(distinct categorie order by categorie) from visible),
   -- A player's own top offer cannot be sold to. Summarize the best external
   -- price once per card, never once per buyer or per owned copy.
   case when not p_mine and not bulk and p_card_id is null then
     (select jsonb_build_object('count',count(*),'total',coalesce(sum(best),0))
      from (select card_id,rarity,is_shiny,is_evolved,max(price) best from ranked
            where buyer_id<>player group by card_id,rarity,is_shiny,is_evolved) offers
      where duplicates or p_owned or exists(select 1 from public.user_cards u
        where u.user_id=player and not u.is_locked
          and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(offers.card_id,offers.rarity,offers.is_shiny,offers.is_evolved)
          and public.market_request_copy_eligible(u))) end,
   (select jsonb_agg(jsonb_build_object(
     'id',r.id,'buyerId',r.buyer_id,'buyer',jsonb_build_object('pseudo',p.pseudo,'avatarUrl',p.avatar_url,'profileStyle',case when not bulk then public.billing_profile_cosmetics(r.buyer_id) end),
     'price',r.price,'net',r.price,'demand',r.demand,'status',r.effective,'refundPending',r.status<>r.effective,
     'paused',p_mine and r.effective='open' and not public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved),
     'renewable',case when p_mine and r.effective='expired' then
        public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
        and (not r.cancel_on_acquisition or public.request_inventory_count(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)=0)
        and not exists(select 1 from public.market_requests newer where
          (newer.buyer_id,newer.card_id,newer.rarity,newer.is_shiny,newer.is_evolved)=(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
          and (newer.created_at,newer.id)>(r.created_at,r.id))
        else false end,
     'competing',case when p_mine and r.effective='open' then public.request_competing_price(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved) end,
     'lockedCount',(select count(*) from public.user_cards uc where uc.user_id=player and uc.is_locked and
       (uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)),
     'cancelOnAcquisition',r.buyer_id=player and r.cancel_on_acquisition,
     'expiresAt',r.expires_at,'createdAt',r.created_at,'mine',r.buyer_id=player,
     'saleId',(select id from public.auctions where buy_request_id=r.id),
     'card',jsonb_build_object('id',r.card_id,'name',r.nom,'category',r.categorie,'anime',r.franchise,'rarity',r.rarity,'image',r.image_url,'shiny',r.is_shiny,'isEvolved',r.is_evolved),
     'ownedCount',public.request_inventory_count(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved),
     'copies',(select coalesce(jsonb_agg(jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention) order by uc.date_obtention,uc.id),'[]'::jsonb)
       from public.user_cards uc where (uc.user_id,uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved)=(player,r.card_id,r.rarity,r.is_shiny,r.is_evolved)
       and public.market_request_copy_eligible(uc)))
     order by case when p_sort='asc' then r.price end,case when p_sort='desc' then -r.price end,case when p_sort='end' then r.expires_at end,r.price desc,r.created_at,r.id)
    from page r join public.user_profiles p on p.user_id=r.buyer_id)
 into categories,opportunities,result;
 return jsonb_build_object('items',coalesce(result,'[]'::jsonb),'categories',coalesce(categories,'[]'::jsonb),
   'opportunities',opportunities,'balance',(select karas_balance from public.user_profiles where user_id=player),
    'filters',jsonb_build_object('rarities',coalesce(pref.alert_rarities,'{}'),'excluded',coalesce(pref.excluded_licenses,'{}'),
      'bestOnly',coalesce(pref.best_only,false),'outbid',coalesce(pref.notify_outbid,false)),
    'notificationsEnabled',coalesce(pref.enabled,true),'duplicatesOnly',coalesce(pref.duplicates_only,false),'minimumPrice',coalesce(pref.minimum_price,10),'summary',summary);
end $$;

create or replace function public.market_request_card_status(
  p_card_id uuid, p_rarity text, p_shiny boolean, p_evolved boolean
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  variant public.card_rarity := p_rarity::public.card_rarity;
  own_price integer;
  best jsonb;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;

  select r.price into own_price from public.market_requests r
    where r.buyer_id=player and r.status='open' and r.expires_at>now()
      and (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(p_card_id,variant,p_shiny,p_evolved);

  -- The top two suffice because a buyer can only have one open request per edition.
  if exists(select 1 from public.user_cards u
    where u.user_id=player and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(p_card_id,variant,p_shiny,p_evolved)
      and public.market_request_copy_eligible(u)) then
    select item into best from jsonb_array_elements(public.browse_market_requests(
      p_options=>'{"skipCategories":true}'::jsonb,p_card_id=>p_card_id,p_rarity=>p_rarity,
      p_owned=>true,p_shiny=>p_shiny,p_evolved=>p_evolved,p_limit=>2
    )->'items') item where not (item->>'mine')::boolean limit 1;
  end if;

  return jsonb_build_object(
    'eligible',public.market_request_has_seller(player,p_card_id,variant,p_shiny,p_evolved),
    'requestedPrice',own_price,'best',best
  );
end $$;

notify pgrst,'reload schema';
commit;

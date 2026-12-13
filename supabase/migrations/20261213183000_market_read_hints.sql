begin;
set local lock_timeout='2s';
-- Set equivalent of wall_actor_visible / can_read_profile_wall for a batch.
-- Auth, deletions, profile visibility, friendships and both block directions
-- are evaluated in the calling statement, never by the cron worker.
create function public.request_visible_sellers(ids uuid[]) returns table(seller uuid)
language sql stable set search_path='' as $$
  with viewer as materialized (
    select u.id from auth.users u where u.id=auth.uid()
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
      and not exists(select 1 from public.account_deletion_log where user_id=u.id)
  )
  select u.id from viewer v cross join auth.users u join public.user_profiles p on p.user_id=u.id
  where u.id=any(ids)
    and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
    and not exists(select 1 from public.account_deletion_log where user_id=u.id)
    and not exists(select 1 from public.user_blocks b where b.blocker_id=v.id and b.blocked_id=u.id)
    and not exists(select 1 from public.user_blocks b where b.blocker_id=u.id and b.blocked_id=v.id)
    and (p.is_public or public.can_view_collection(v.id,u.id))
$$;
revoke all on function public.request_visible_sellers(uuid[]) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.refresh_market_counts()
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  with reserved as materialized (
   -- Build the small set once per statement, even for thousands of variants.
   select unnest(t.offered_card_ids || t.requested_card_ids) as copy_id
   from public.trade_offers t where t.status in ('pending','quarantined')

  ), candidates as (
    select r.id,s.seller,s.copy_id
    from public.market_requests r
    cross join lateral (
      select u.user_id as seller,u.id as copy_id from public.user_cards u
      where (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
        and u.user_id<>r.buyer_id and not u.is_locked
        and not exists(select 1 from reserved t where t.copy_id=u.id)
        and not exists(select 1 from public.auctions a where a.card_instance_id=u.id and a.status='active')
        and not exists(select 1 from public.anticheat_trade_card_holds h where h.card_id=u.id)
        and not exists(select 1 from public.black_market_stock b where b.card_instance_id=u.id and b.card_id is not null)
        and not public.users_blocked(r.buyer_id,u.user_id)
      limit 1
    ) s
    where r.status='open' and r.expires_at>statement_timestamp()
  )
  insert into public.market_count_snapshot(totals,measured_at)
  select jsonb_build_object(
    'auctions',(select count(*) from public.auctions a where a.status='active'
      and (a.card_snapshot is not null or exists(select 1 from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.id=a.card_instance_id))),
    'candidates',coalesce(jsonb_agg(c),'[]'::jsonb)
  ),statement_timestamp() from candidates c
  on conflict(singleton) do update set totals=excluded.totals,measured_at=excluded.measured_at;
$function$
;

CREATE OR REPLACE FUNCTION public.market_request_supplied_ids(p_ids uuid[], p_viewer uuid)
 RETURNS TABLE(id uuid)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
begin
 return query
 with orders as materialized (
   select r.id,r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved
   from unnest(p_ids) wanted(id) join public.market_requests r on r.id=wanted.id
 ), buyers as materialized (
   select b.buyer_id from (select distinct buyer_id from orders) b
   where p_viewer is null or (
     not exists(select 1 from public.user_blocks u where u.blocker_id=p_viewer and u.blocked_id=b.buyer_id)
     and not exists(select 1 from public.user_blocks u where u.blocked_id=p_viewer and u.blocker_id=b.buyer_id))
 ), reserved as materialized (
   -- Build the small set once per statement, even for thousands of variants.
   select unnest(t.offered_card_ids || t.requested_card_ids) as copy_id
   from public.trade_offers t where t.status in ('pending','quarantined')
 ), snapshot_copies as materialized (
   select h.id,h.copy_id
   from public.market_count_snapshot snap
   cross join lateral jsonb_to_recordset(snap.totals->'candidates') h(id uuid,copy_id uuid)
   join orders wanted on wanted.id=h.id
   where snap.measured_at>=statement_timestamp()-interval '45 seconds'
     and cardinality(p_ids)>20
 ), checked_copies as materialized (
   -- A hint saves the variant search, never the live ownership/hold checks.
   select h.id,u.user_id as seller,u.card_id,u.rarity,u.is_shiny,u.is_evolved
   from snapshot_copies h join public.user_cards u on u.id=h.copy_id
   where not u.is_locked
       and not exists(select 1 from reserved t where t.copy_id=u.id)
       and not exists(select 1 from public.auctions a where a.card_instance_id=u.id and a.status='active')
       and not exists(select 1 from public.anticheat_trade_card_holds h where h.card_id=u.id)
       and not exists(select 1 from public.black_market_stock b where b.card_instance_id=u.id and b.card_id is not null)
 ), hints as materialized (
   select h.id,h.seller from checked_copies h join orders o using(id)
   where (h.card_id,h.rarity,h.is_shiny,h.is_evolved)=(o.card_id,o.rarity,o.is_shiny,o.is_evolved)
 ), supply as materialized (
   select v.*,s.user_id as seller
   from (select distinct card_id,rarity,is_shiny,is_evolved from orders o
     where not exists(select 1 from hints h where h.id=o.id)) v
   cross join lateral (
     select u.user_id from public.user_cards u
     where (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(v.card_id,v.rarity,v.is_shiny,v.is_evolved)
       and not u.is_locked
       and not exists(select 1 from reserved t where t.copy_id=u.id)
       and not exists(select 1 from public.auctions a where a.card_instance_id=u.id and a.status='active')
       and not exists(select 1 from public.anticheat_trade_card_holds h where h.card_id=u.id)
       and not exists(select 1 from public.black_market_stock b where b.card_instance_id=u.id and b.card_id is not null)
     limit 1
   ) s
 ), choices as materialized (
   select o.*,h.seller from orders o join hints h using(id)
   union all
   select o.*,s.seller from orders o join supply s using(card_id,rarity,is_shiny,is_evolved)
   where not exists(select 1 from hints h where h.id=o.id)
 ), sellers as materialized (
   select * from public.request_visible_sellers(array(select distinct seller from choices))
 )
 select m.id from choices m join buyers using(buyer_id) left join sellers v on v.seller=m.seller
 -- Same symmetric, non-null keys as users_blocked. Resolve the two sets once
 -- rather than calling a security-definer function for every buyer/seller pair.
 where case when v.seller is not null and m.buyer_id<>m.seller
   and (m.buyer_id,m.seller) not in (select blocker_id,blocked_id from public.user_blocks)
   and (m.seller,m.buyer_id) not in (select blocker_id,blocked_id from public.user_blocks)
   then true else
   public.market_request_has_seller(m.buyer_id,m.card_id,m.rarity,m.is_shiny,m.is_evolved) end;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.get_market_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare snapshot jsonb;
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select totals into snapshot from public.market_count_snapshot
    where measured_at >= statement_timestamp()-interval '45 seconds'
      and totals ? 'candidates';
  if snapshot is null then return public.compute_market_counts(); end if;

  return (
    with candidates as materialized (
      select * from jsonb_to_recordset(snapshot->'candidates') as c(id uuid,seller uuid)
    ), sellers as materialized (
      select * from public.request_visible_sellers(array(select distinct seller from candidates))
    )
    select jsonb_build_object('auctions',snapshot->'auctions','requests',count(*))
    from candidates c left join sellers s using(seller)
    join public.market_requests r on r.id=c.id
    where r.status='open' and r.expires_at>statement_timestamp()
      and case when s.seller is not null
        and (r.buyer_id,c.seller) not in (select blocker_id,blocked_id from public.user_blocks)
        and (c.seller,r.buyer_id) not in (select blocker_id,blocked_id from public.user_blocks) then true
        else public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved) end
  );
end $function$
;

CREATE OR REPLACE FUNCTION public.browse_market_requests(p_options jsonb, p_query text DEFAULT ''::text, p_owned boolean DEFAULT false, p_mine boolean DEFAULT false, p_card_id uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_offset integer DEFAULT 0, p_shiny boolean DEFAULT NULL::boolean, p_evolved boolean DEFAULT NULL::boolean, p_rarity text DEFAULT NULL::text, p_category text DEFAULT NULL::text, p_sort text DEFAULT 'desc'::text, p_notice uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     'expired',count(*) filter(where status='expired' or (status='open' and expires_at<=now())))
     into summary from public.market_requests where buyer_id=player;
 end if;
 -- Keep the legacy all-category list for initial and unfiltered loads.
 -- On searches, reuse the client's categories and narrow the candidates first.
 with candidates as materialized (
   select r.*,c.nom,c.franchise,c.image_url,c.categorie,
     case when r.status='open' and r.expires_at<=now() then 'expired' else r.status end effective
   from public.market_requests r join public.cards c on c.id=r.card_id
   where (case when p_mine then r.buyer_id=player and r.status<>'cancelled' else r.status='open' and r.expires_at>now() end)
     and (selected_ids is null or r.id=any(selected_ids))
     and (not coalesce((p_options->>'skipCategories')::boolean,false) or (
       (p_card_id is null or r.card_id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
       and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved)
       and (coalesce(p_rarity,'')='' or r.rarity::text=any(public.card_filter_values(upper(p_rarity))))
       and (coalesce(p_category,'')='' or c.categorie=p_category)))
 ), visible as materialized (
   select r.* from candidates r
   where (p_mine or r.id in (select s.id from public.market_request_supplied_ids(
       array(select c.id from candidates c where not p_mine),player) s))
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
 ), styles as materialized (
   select buyer_id,public.billing_profile_cosmetics(buyer_id) as style
   from (select distinct buyer_id from page where not bulk) buyers
 )
 select case when not coalesce((p_options->>'skipCategories')::boolean,false)
    then (select jsonb_agg(distinct categorie order by categorie) from visible) end,
   -- A player's own top offer cannot be sold to. Summarize the best external
   -- price once per card, never once per buyer or per owned copy.
   case when not p_mine and not bulk and p_card_id is null
     and not coalesce((p_options->>'skipOpportunities')::boolean,false) then
     (select jsonb_build_object('count',count(*),'total',coalesce(sum(best),0))
      from (select card_id,rarity,is_shiny,is_evolved,max(price) best from ranked
            where buyer_id<>player group by card_id,rarity,is_shiny,is_evolved) offers
      where duplicates or p_owned or exists(select 1 from public.user_cards u
        where u.user_id=player and not u.is_locked
          and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(offers.card_id,offers.rarity,offers.is_shiny,offers.is_evolved)
          and public.market_request_copy_eligible(u))) end,
   (select jsonb_agg(jsonb_build_object(
     'id',r.id,'buyerId',r.buyer_id,'buyer',jsonb_build_object('pseudo',p.pseudo,'avatarUrl',p.avatar_url,'profileStyle',styles.style),
     'price',r.price,'net',r.price-public.market_request_fee(r.price),'demand',r.demand,'status',r.effective,'refundPending',r.status<>r.effective,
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
    from page r join public.user_profiles p on p.user_id=r.buyer_id left join styles on styles.buyer_id=r.buyer_id)
 into categories,opportunities,result;
 return jsonb_build_object('items',coalesce(result,'[]'::jsonb),'categories',coalesce(categories,'[]'::jsonb),
   'opportunities',opportunities,'balance',(select karas_balance from public.user_profiles where user_id=player),
    'filters',jsonb_build_object('rarities',coalesce(pref.alert_rarities,'{}'),'excluded',coalesce(pref.excluded_licenses,'{}'),
      'bestOnly',coalesce(pref.best_only,false),'outbid',coalesce(pref.notify_outbid,false)),
    'notificationsEnabled',coalesce(pref.enabled,true),'duplicatesOnly',coalesce(pref.duplicates_only,false),'minimumPrice',coalesce(pref.minimum_price,10),'summary',summary);
end $function$
;
commit;

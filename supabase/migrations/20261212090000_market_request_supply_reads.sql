begin;
set local lock_timeout='5s';

-- Reuse the query plan, never the result, for these per-copy checks.
-- Keep the same eligibility predicates and the existing private permissions.
create or replace function public.market_request_copy_eligible(p_copy public.user_cards)
returns boolean language plpgsql stable set search_path='' as $fn$
begin
 return not p_copy.is_locked
 and not exists(select 1 from public.auctions where card_instance_id=p_copy.id and status='active')
 and not exists(select 1 from public.trade_offers where status in('pending','quarantined')
   and (p_copy.id=any(offered_card_ids) or p_copy.id=any(requested_card_ids)))
 and not exists(select 1 from public.anticheat_trade_card_holds where card_id=p_copy.id)
 and not exists(select 1 from public.black_market_stock where card_instance_id=p_copy.id and card_id is not null);
end;
$fn$;

-- The caller has already filtered open, unexpired orders. Find one candidate
-- seller per requested variant for this statement only. Never cache eligibility
-- across players or statements. A buyer who cannot use that seller still gets
-- the full, buyer-specific check for alternatives.
-- A generic plan estimates 10 IDs even for 25,000 requests and can join
-- every order to every variant. Plan this query for the actual input size.
create or replace function public.market_request_supplied_ids(p_ids uuid[],p_viewer uuid)
returns table(id uuid) language plpgsql stable set search_path='' set plan_cache_mode=force_custom_plan as $s$
begin
 return query
 with orders as materialized (
   select r.id,r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved
   from unnest(p_ids) wanted(id) join public.market_requests r on r.id=wanted.id
 ), buyers as materialized (
   select b.buyer_id from (select distinct buyer_id from orders) b
   where p_viewer is null or not public.users_blocked(p_viewer,b.buyer_id)
 ), supply as materialized (
   select v.*,s.user_id as seller
   from (select distinct card_id,rarity,is_shiny,is_evolved from orders) v
   cross join lateral (
     select u.user_id from public.user_cards u
     where (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(v.card_id,v.rarity,v.is_shiny,v.is_evolved)
       and not u.is_locked and public.market_request_copy_eligible(u)
     limit 1
   ) s
 ), sellers as materialized (
   select seller,public.wall_actor_visible(seller) as visible
   from (select distinct seller from supply) s
 ), matched as materialized (
   select o.*,s.seller,v.visible from orders o join buyers using(buyer_id)
   join supply s using(card_id,rarity,is_shiny,is_evolved)
   join sellers v on v.seller=s.seller
 )
 select m.id from matched m
 -- Same symmetric, non-null keys as users_blocked. Resolve the two sets once
 -- rather than calling a security-definer function for every buyer/seller pair.
 where case when m.visible and m.buyer_id<>m.seller
   and (m.buyer_id,m.seller) not in (select blocker_id,blocked_id from public.user_blocks)
   and (m.seller,m.buyer_id) not in (select blocker_id,blocked_id from public.user_blocks)
   then true else
   public.market_request_has_seller(m.buyer_id,m.card_id,m.rarity,m.is_shiny,m.is_evolved) end;
end;
$s$;
revoke all on function public.market_request_supplied_ids(uuid[],uuid) from public,anon,authenticated,service_role;

create or replace function public.get_market_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return jsonb_build_object(
    'auctions',(select count(*) from public.auctions a where a.status='active'
      and (a.card_snapshot is not null or exists(select 1 from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.id=a.card_instance_id))),
    'requests',(select count(*) from public.market_request_supplied_ids(
      array(select r.id from public.market_requests r where r.status='open' and r.expires_at>statement_timestamp()),null))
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

notify pgrst,'reload schema';
commit;

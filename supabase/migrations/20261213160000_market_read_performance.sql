begin;
set local lock_timeout='2s';

-- Both predicates must match the partial indexes (including quarantine).
create index trade_offers_live_offered on public.trade_offers using gin(offered_card_ids)
  where status in ('pending','quarantined');
create index trade_offers_live_requested on public.trade_offers using gin(requested_card_ids)
  where status in ('pending','quarantined');

create or replace function public.market_request_copy_eligible(p_copy public.user_cards)
returns boolean language plpgsql stable set search_path='' as $fn$
begin
 return not p_copy.is_locked
 and not exists(select 1 from public.auctions where card_instance_id=p_copy.id and status='active')
 and not exists(select 1 from public.trade_offers where status in('pending','quarantined')
   and (offered_card_ids @> array[p_copy.id] or requested_card_ids @> array[p_copy.id]))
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
 ), reserved as materialized (
   -- Build the small set once per statement, even for thousands of variants.
   select unnest(t.offered_card_ids || t.requested_card_ids) as copy_id
   from public.trade_offers t where t.status in ('pending','quarantined')
 ), supply as materialized (
   select v.*,s.user_id as seller
   from (select distinct card_id,rarity,is_shiny,is_evolved from orders) v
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


-- Only the global navigation counters can lag. Individual reads, inventory
-- checks and settlement never consult this row. Fall back live if cron stops.
create table public.market_count_snapshot (
  singleton boolean primary key default true check(singleton),
  totals jsonb not null, measured_at timestamptz not null
);
alter table public.market_count_snapshot enable row level security;
revoke all on public.market_count_snapshot from public,anon,authenticated,service_role;

create function public.compute_market_counts() returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'auctions',(select count(*) from public.auctions a where a.status='active'
      and (a.card_snapshot is not null or exists(select 1 from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.id=a.card_instance_id))),
    'requests',(select count(*) from public.market_request_supplied_ids(
      array(select r.id from public.market_requests r where r.status='open' and r.expires_at>statement_timestamp()),null))
  );

$$;
revoke all on function public.compute_market_counts() from public,anon,authenticated,service_role;

create function public.refresh_market_counts() returns void
language sql set search_path='' as $$
  insert into public.market_count_snapshot(totals,measured_at)
    values(public.compute_market_counts(),statement_timestamp())
    on conflict(singleton) do update set totals=excluded.totals,measured_at=excluded.measured_at;
$$;
revoke all on function public.refresh_market_counts() from public,anon,authenticated,service_role;

create or replace function public.get_market_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return coalesce((select totals from public.market_count_snapshot
    where measured_at >= statement_timestamp()-interval '45 seconds'),public.compute_market_counts());
end $$;
select cron.schedule('refresh-market-counts','15 seconds','select public.refresh_market_counts()');
commit;

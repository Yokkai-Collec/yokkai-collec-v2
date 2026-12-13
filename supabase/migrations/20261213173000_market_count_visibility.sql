begin;
set local lock_timeout='2s';

-- pg_cron has no auth.uid(). Cache a candidate per order, never the result
-- of a viewer's privacy check. Only the authenticated RPC returns counts.
create or replace function public.refresh_market_counts() returns void
language sql set search_path='' as $$
  with reserved as materialized (
   -- Build the small set once per statement, even for thousands of variants.
   select unnest(t.offered_card_ids || t.requested_card_ids) as copy_id
   from public.trade_offers t where t.status in ('pending','quarantined')

  ), candidates as (
    select r.id,s.seller
    from public.market_requests r
    cross join lateral (
      select u.user_id as seller from public.user_cards u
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
$$;

create or replace function public.get_market_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
      select seller,public.wall_actor_visible(seller) visible
      from (select distinct seller from candidates) s
    )
    select jsonb_build_object('auctions',snapshot->'auctions','requests',count(*))
    from candidates c join sellers s using(seller)
    join public.market_requests r on r.id=c.id
    where r.status='open' and r.expires_at>statement_timestamp()
      and case when s.visible and not public.users_blocked(r.buyer_id,c.seller) then true
        else public.market_request_has_seller(r.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved) end
  );
end $$;
commit;

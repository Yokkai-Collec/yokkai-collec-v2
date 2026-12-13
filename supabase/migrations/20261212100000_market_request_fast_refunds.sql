begin;
set local lock_timeout='5s';

-- One bounded transaction per tick. The fixed cutoff lets the partial
-- (expires_at, id) index answer the idle check without scanning open orders.
create or replace function public.expire_market_requests() returns integer
language plpgsql security definer set search_path='' as $$
declare
  cutoff timestamptz:=clock_timestamp();
  refund record;
  total integer:=0;
begin
  if not exists(select 1 from public.market_requests where status='open' and expires_at<=cutoff) then
    return 0;
  end if;

  for refund in
    with due as materialized (
      -- Skip in-flight orders and wallets. Keep both locks through credit.
      select r.id,r.buyer_id,r.price,r.expires_at,p.karas_balance
      from public.market_requests r join public.user_profiles p on p.user_id=r.buyer_id
      where r.status='open' and r.expires_at<=cutoff
        and r.price<=2147483647-p.karas_balance
      order by r.expires_at,r.id
      limit 5000
      for update of r skip locked
      for no key update of p skip locked
    ), priced as (
      -- An integer wallet near its ceiling must not roll back other players'
      -- refunds. Unpayable orders stay open and reserved for a later tick.
      select id,karas_balance,sum(price) over (
        partition by buyer_id order by expires_at,id rows unbounded preceding
      ) as amount from due
    ), closed as (
      update public.market_requests r set status='expired',closed_at=cutoff
      -- Due rows are locked above. Join by primary key even when statistics
      -- still predict almost no expirations at the current cutoff.
      from priced d where r.id=d.id
        and d.amount<=2147483647-d.karas_balance
      returning r.buyer_id,r.price
    )
    select buyer_id,sum(price)::integer as amount,count(*)::integer as quantity
    from closed group by buyer_id order by buyer_id
  loop
    -- A failed credit rolls back the status changes and all preceding credits.
    perform public.credit_karas(refund.buyer_id,refund.amount);
    total:=total+refund.quantity;
  end loop;
  return total;
end $$;

revoke all on function public.expire_market_requests() from public,anon,authenticated,service_role;
-- Reuse the original named job. Requires pg_cron with second-based schedules.
select cron.schedule('expire-market-requests','5 seconds','select public.expire_market_requests()');
commit;

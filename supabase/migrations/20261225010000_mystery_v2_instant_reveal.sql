begin;
set local lock_timeout = '5s';

-- A viewer reaching zero can settle this round only. Keep get_auction
-- read-only, and leave the existing worker in place for unattended rounds.
create function public.finish_mystery_v2(p_auction_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists (
    select 1 from public.mystery_v2_rounds r
      join public.auctions a on a.id = r.auction_id
      where a.id = p_auction_id and a.is_mystery
        and (select enabled from public.event_runtime_config where singleton)
  ) then raise exception 'AUCTION_NOT_FOUND'; end if;

  -- Wait for any in-flight bid or settlement. Under READ COMMITTED the
  -- predicates are rechecked on the locked row, including a moved deadline.
  -- Most requests (early, late or retries) never take a write lock.
  perform 1 from public.auctions a
    where a.id = p_auction_id and a.is_mystery and a.status = 'active'
      and a.ends_at <= clock_timestamp()
    for update;
  if found then
    perform public.close_mystery_v2(p_auction_id);
  end if;
  return public.get_auction(p_auction_id);
end $$;
revoke all on function public.finish_mystery_v2(uuid) from public, anon, authenticated, service_role;
grant execute on function public.finish_mystery_v2(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

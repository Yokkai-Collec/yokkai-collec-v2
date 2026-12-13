begin;
set local lock_timeout = '3s';

-- Match the existing auction catalogue projection; request deadlines apply before cron.
create function public.get_market_counts() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return jsonb_build_object(
    'auctions',(select count(*) from public.auctions a where a.status='active'
      and (a.card_snapshot is not null or exists(select 1 from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.id=a.card_instance_id))),
    'requests',(select count(*) from public.market_requests r where r.status='open' and r.expires_at>statement_timestamp())
  );
end $$;
revoke all on function public.get_market_counts() from public,anon,authenticated,service_role;
grant execute on function public.get_market_counts() to authenticated;
notify pgrst,'reload schema';
commit;

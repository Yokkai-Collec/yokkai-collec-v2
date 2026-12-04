begin;
set local lock_timeout = '5s';

create function public.christmas_tree_milestone_notices(p_seen integer[] default null) returns integer[]
language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  today date := public.christmas_day(statement_timestamp());
  reached integer[];
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_seen is null then
    perform public.assert_player_not_banned();
  else
    player := public.christmas_player();
  end if;

  reached := array(
    select milestone from public.christmas_event e
    cross join (values (25), (50), (75), (100)) as thresholds(milestone)
    where e.singleton and today >= e.starts_on and today < e.ends_on
      and e.tree_total::bigint * 100 >= e.tree_goal::bigint * milestone
    order by milestone
  );
  if p_seen is not null then
    insert into public.christmas_tree_reward_receipts(user_id, milestone)
      select player, milestone from unnest(reached) as milestones(milestone)
      where milestone = any(p_seen)
      on conflict do nothing;
  end if;

  return array(
    select milestone from unnest(reached) as earned(milestone)
    where not exists (
      select 1 from public.christmas_tree_reward_receipts r
      where r.user_id = player and r.milestone = earned.milestone
    )
    order by milestone
  );
end;
$$;

-- The notice can be acknowledged before the player visits the shop.
do $migration$
declare
  definition text := pg_get_functiondef('public.claim_christmas_tree_shop_gift(text)'::regprocedure);
  receipt_insert text := 'insert into public.christmas_tree_reward_receipts(user_id, milestone) values (player, 25)';
begin
  if strpos(definition, receipt_insert || ';') = 0 then
    raise exception 'Christmas tree shop gift receipt patch missing';
  end if;
  execute replace(definition, receipt_insert || ';', receipt_insert || ' on conflict do nothing;');
end;
$migration$;

revoke all on function public.christmas_tree_milestone_notices(integer[]) from public, anon, authenticated, service_role;
grant execute on function public.christmas_tree_milestone_notices(integer[]) to authenticated;

notify pgrst, 'reload schema';
commit;

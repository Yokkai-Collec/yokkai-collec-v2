begin;

create table public.christmas_tree_reward_receipts (
  user_id uuid not null references auth.users(id) on delete cascade,
  milestone integer not null check (milestone in (25, 50, 75, 100)),
  primary key (user_id, milestone)
);
alter table public.christmas_tree_reward_receipts enable row level security;
revoke all on public.christmas_tree_reward_receipts from public, anon, authenticated, service_role;

do $patch$
declare
  definition text := pg_get_functiondef('public.get_christmas_event()'::regprocedure);
  previous text := $old$    'treeRewardClaimed',$old$;
begin
  if strpos(definition, previous) = 0 then
    raise exception 'Christmas tree reward receipt patch missing';
  end if;
  execute replace(definition, previous, $new$    'treeMilestonesToReveal', coalesce((
      select jsonb_agg(reward.milestone order by reward.milestone)
      from (
        select c.milestone from public.christmas_tree_milestone_claims c where c.user_id = player
        union all
        select 100 where exists(select from public.christmas_packs where user_id = player and kind = 'tree')
      ) reward
      where not exists (
        select 1 from public.christmas_tree_reward_receipts r
        where r.user_id = player and r.milestone = reward.milestone
      )
    ), '[]'::jsonb),
    'treeRewardClaimed',$new$);
end $patch$;

create function public.sync_christmas_tree_rewards(p_seen integer default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  season public.christmas_event%rowtype;
  reached_milestone integer;
  delivered boolean := false;
begin
  select * into season from public.christmas_event where singleton;
  if not found then return null; end if;
  if p_seen is not null then
    insert into public.christmas_tree_reward_receipts(user_id, milestone)
      select player, p_seen
      where exists (
        select from public.christmas_tree_milestone_claims c where c.user_id = player and c.milestone = p_seen
      ) or (
        p_seen = 100 and exists(select from public.christmas_packs where user_id = player and kind = 'tree')
      )
      on conflict do nothing;
  end if;

  if today >= season.starts_on and today < season.ends_on then
    for reached_milestone in 25..75 by 25 loop
      if season.tree_total::bigint * 100 >= season.tree_goal::bigint * reached_milestone
        and not exists (
          select 1 from public.christmas_tree_milestone_claims c where c.user_id = player and c.milestone = reached_milestone
        ) then
        perform public.claim_christmas_tree_milestone(player, reached_milestone, gen_random_uuid());
        delivered := true;
      end if;
    end loop;
    if season.tree_total >= season.tree_goal then
      insert into public.christmas_packs(user_id, kind, request_id)
        values (player, 'tree', gen_random_uuid()) on conflict do nothing;
      delivered := delivered or found;
    end if;
  end if;

  return jsonb_build_object('event', public.get_christmas_event(), 'delivered', delivered);
end;
$$;
revoke all on function public.sync_christmas_tree_rewards(integer) from public, anon, authenticated, service_role;
grant execute on function public.sync_christmas_tree_rewards(integer) to authenticated;

notify pgrst, 'reload schema';
commit;

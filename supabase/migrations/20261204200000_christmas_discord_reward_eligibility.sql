begin;
set local lock_timeout = '5s';

-- Reuse the receipt issued by the server after Discord membership verification.
-- Its unique Discord ID prevents the same identity from unlocking another account.
create function public.christmas_has_verified_discord(p_player uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from public.discord_reward_claims where user_id = p_player);
$$;
revoke all on function public.christmas_has_verified_discord(uuid) from public, anon, authenticated, service_role;

do $migration$
declare
  patch record;
  definition text;
  previous text;
begin
  for patch in select * from (values
    ('public.get_christmas_event()',
      $$    'goldPacks', coalesce(($$,
      $$    'discordVerified', public.christmas_has_verified_discord(player),
    'goldPacks', coalesce(($$),
    ('public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $$  if reward.kind = 'back' then$$,
      $$  if reward.kind = 'regular_lr' and not public.christmas_has_verified_discord(p_player) then
    raise exception 'CHRISTMAS_DISCORD_REQUIRED';
  end if;

  if reward.kind = 'back' then$$),
    ('public.claim_christmas_tree_milestone(uuid,integer,uuid)',
      $$  -- Match the lock order of open_regular_pack when publishing a pack credit.$$,
      $$  if p_milestone in (50, 75) and not public.christmas_has_verified_discord(p_player) then
    raise exception 'CHRISTMAS_DISCORD_REQUIRED';
  end if;

  -- Match the lock order of open_regular_pack when publishing a pack credit.$$),
    ('public.christmas_event_action(text,integer,uuid)',
      $$    if season.tree_total < season.tree_goal then raise exception 'CHRISTMAS_TREE_LOCKED'; end if;$$,
      $$    if season.tree_total < season.tree_goal then raise exception 'CHRISTMAS_TREE_LOCKED'; end if;
    if not public.christmas_has_verified_discord(player) and not exists (
      select from public.christmas_packs where user_id = player and kind = 'tree'
    ) then raise exception 'CHRISTMAS_DISCORD_REQUIRED'; end if;$$),
    ('public.sync_christmas_tree_rewards(integer)',
      $$  delivered boolean := false;$$,
      $$  delivered boolean := false;
  discord_verified boolean := public.christmas_has_verified_discord(player);$$),
    ('public.sync_christmas_tree_rewards(integer)',
      $$      if season.tree_total::bigint * 100 >= season.tree_goal::bigint * reached_milestone$$,
      $$      if (reached_milestone = 25 or discord_verified)
        and season.tree_total::bigint * 100 >= season.tree_goal::bigint * reached_milestone$$),
    ('public.sync_christmas_tree_rewards(integer)',
      $$    if season.tree_total >= season.tree_goal then$$,
      $$    if discord_verified and season.tree_total >= season.tree_goal then$$)
  ) as patches(signature, before_sql, after_sql)
  loop
    previous := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    definition := replace(previous, patch.before_sql, patch.after_sql);
    if definition = previous then
      raise exception 'Christmas Discord gate missing in %: %', patch.signature, patch.before_sql;
    end if;
    execute definition;
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
commit;

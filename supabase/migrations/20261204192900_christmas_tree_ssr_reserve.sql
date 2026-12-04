begin;

-- Each pending milestone already owns its credit. Remove the mirror in the
-- regular bonus balance without touching opened milestones or other bonuses.
update public.user_profiles p
set bonus_regular_packs = greatest(0, p.bonus_regular_packs - rewards.quantity)
from (
  select user_id, count(*)::integer as quantity
  from public.christmas_tree_milestone_claims
  where regular_pack_pending
  group by user_id
) rewards
where p.user_id = rewards.user_id;

do $patch$
declare
  patch record;
  definition text;
  previous text;
begin
  for patch in select * from (values
    ('public.claim_christmas_tree_milestone(uuid,integer,uuid)',
      $$  else
    update public.user_profiles set bonus_regular_packs = bonus_regular_packs + 1
      where user_id = p_player;$$, ''),
    ('public.get_christmas_event()',
      $$    'goldPacks', coalesce(($$,
      $$    'treeSsrPacks', coalesce((
      select jsonb_agg(case when c.milestone = 50 then 1 else 2 end order by c.milestone)
      from public.christmas_tree_milestone_claims c
      where c.user_id = player and c.regular_pack_pending
    ), '[]'::jsonb),
    'goldPacks', coalesce(($$)
  ) as patches(signature, before_sql, after_sql)
  loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition, patch.before_sql) = 0 then
      raise exception 'Tree booster patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.before_sql, patch.after_sql);
  end loop;

  definition := replace(pg_get_functiondef('public.open_regular_pack_for_kind(boolean)'::regprocedure), chr(13), '');
  for patch in select * from (values
    ($$public.open_regular_pack_for_kind(p_gold boolean)$$,
     $$public.open_regular_pack_for_kind(p_gold boolean, p_tree_ssrs integer)$$),
    ($$  tree_milestone integer;
$$, ''),
    ($$  else
  if bonus=0 and deadline>server_now then raise exception 'PACK_NOT_READY'; end if;

  if bonus > 0 then
    update public.christmas_tree_milestone_claims c set regular_pack_pending = false
    where c.user_id = player_id and c.milestone = (
      select pending.milestone from public.christmas_tree_milestone_claims pending
      where pending.user_id = player_id and pending.regular_pack_pending
      order by pending.milestone limit 1
    )
    returning c.milestone into tree_milestone;
  end if;

  if tree_milestone is not null then
    source_name := 'christmas_tree';
    guaranteed_ssr_count := case when tree_milestone = 50 then 1 else 2 end;$$,
      $$  elsif p_tree_ssrs is not null then
    update public.christmas_tree_milestone_claims
    set regular_pack_pending = false
    where user_id = player_id and regular_pack_pending
      and milestone = case p_tree_ssrs when 1 then 50 when 2 then 75 end;
    if not found then raise exception 'PACK_NOT_READY'; end if;
    source_name := 'christmas_tree';
    guaranteed_ssr_count := p_tree_ssrs;$$),
    ($$  elsif bonus>0 and exists(select 1 from public.maintenance_pack_grants$$,
     $$  else
  if bonus=0 and deadline>server_now then raise exception 'PACK_NOT_READY'; end if;
  if bonus>0 and exists(select 1 from public.maintenance_pack_grants$$),
    ($$  if not p_gold then$$, $$  if not p_gold and p_tree_ssrs is null then$$)
  ) as patches(before_sql, after_sql)
  loop
    previous := definition;
    definition := replace(definition, patch.before_sql, patch.after_sql);
    if previous = definition then raise exception 'Tree booster draw patch missing: %', patch.before_sql; end if;
  end loop;
  execute definition;
end $patch$;

revoke all on function public.open_regular_pack_for_kind(boolean, integer)
from public, anon, authenticated, service_role;

create or replace function public.open_regular_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.open_regular_pack_for_kind(false, null);
$$;

create or replace function public.open_gold_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.open_regular_pack_for_kind(true, null);
$$;

create function public.open_tree_ssr_pack(p_ssr_count integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if p_ssr_count is null or p_ssr_count not in (1, 2) then
    raise exception 'INVALID_PACK_COUNT';
  end if;
  return public.open_regular_pack_for_kind(false, p_ssr_count);
end;
$$;

drop function public.open_regular_pack_for_kind(boolean);
revoke all on function public.open_tree_ssr_pack(integer) from public, anon, authenticated, service_role;
grant execute on function public.open_tree_ssr_pack(integer) to authenticated;

notify pgrst, 'reload schema';
commit;

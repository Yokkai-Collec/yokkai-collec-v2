begin;

-- The Advent claim remains the source of truth for the unspent Gold Pack.
-- Remove its mirror from the regular bonus balance for existing players.
update public.user_profiles p
set bonus_regular_packs = greatest(0, p.bonus_regular_packs - c.packs_remaining)
from public.christmas_advent_claims c
where c.user_id = p.user_id and c.day = 15
  and c.granted_kind = 'regular_lr' and c.packs_remaining > 0;

do $patch$
declare
  patch record;
  definition text;
  previous text;
begin
  for patch in select * from (values
    ('public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $$when 'regular', 'regular_lr' then$$,
      $$when 'regular_lr' then null;
  when 'regular' then$$),
    ('public.get_christmas_event()',
      $$    'gifts', ($$,
      $$    'goldPacks', coalesce((
      select c.packs_remaining from public.christmas_advent_claims c
      where c.user_id = player and c.day = 15 and c.granted_kind = 'regular_lr'
    ), 0),
    'gifts', ($$)
  ) as patches(signature, before_sql, after_sql)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, patch.before_sql) = 0 then
      raise exception 'Gold Pack patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.before_sql, patch.after_sql);
  end loop;

  -- Keep the same five-card draw, provenance, achievements and LR pity.
  definition := pg_get_functiondef('public.open_regular_pack()'::regprocedure);
  for patch in select * from (values
    ($$public.open_regular_pack()$$, $$public.open_regular_pack_for_kind(p_gold boolean)$$),
    ($$  if bonus=0 and deadline>server_now then raise exception 'PACK_NOT_READY'; end if;$$,
      $$  if p_gold then
    if not public.take_christmas_pack_credit(player_id, 'regular_lr') then
      raise exception 'PACK_NOT_READY';
    end if;
    source_name := 'christmas_advent';
    guaranteed_lr := true;
  else
  if bonus=0 and deadline>server_now then raise exception 'PACK_NOT_READY'; end if;$$),
    ($$  elsif bonus>0 and public.take_christmas_pack_credit(player_id, 'regular_lr') then
    source_name:='christmas_advent';
    guaranteed_lr := true;
$$, ''),
    ($$  select array[count(*) filter(where rarete_base='C')$$,
      $$  end if;

  select array[count(*) filter(where rarete_base='C')$$),
    ($$  update public.user_profiles set
    bonus_regular_packs=case$$,
      $$  if not p_gold then
  update public.user_profiles set
    bonus_regular_packs=case$$),
    ($$  perform public.ensure_achievement_stats(player_id);$$,
      $$  end if;
  perform public.ensure_achievement_stats(player_id);$$)
  ) as patches(before_sql, after_sql)
  loop
    previous := definition;
    definition := replace(definition, patch.before_sql, patch.after_sql);
    if previous = definition then raise exception 'Gold Pack draw patch missing: %', patch.before_sql; end if;
  end loop;
  execute definition;
end $patch$;

revoke all on function public.open_regular_pack_for_kind(boolean)
from public, anon, authenticated, service_role;

create or replace function public.open_regular_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.open_regular_pack_for_kind(false);
$$;

create function public.open_gold_pack() returns jsonb
language sql security definer set search_path = '' as $$
  select public.open_regular_pack_for_kind(true);
$$;

revoke all on function public.open_gold_pack() from public, anon, authenticated, service_role;
grant execute on function public.open_gold_pack() to authenticated;

notify pgrst, 'reload schema';
commit;

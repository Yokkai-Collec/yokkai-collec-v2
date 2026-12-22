begin;
set local lock_timeout = '3s';

-- A missing row means zero misses. Count new offers, never the card kept.
create table public.decision_pack_ssr_pity (
  user_id uuid primary key references public.user_profiles(user_id) on delete cascade,
  misses smallint not null check (misses between 0 and 13)
);
alter table public.decision_pack_ssr_pity enable row level security;
revoke all on public.decision_pack_ssr_pity from public, anon, authenticated, service_role;

-- Preserve the existing daily quota, bonus credits, role grants and pending
-- choice path. The profile lock already serializes the whole draw per user.
do $migration$
declare
  draw constant text := 'public.open_decision_pack()';
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.get_decision_pack_status()',
      $old$    'resetTimeZone','Europe/Paris',$old$,
      $new$    'resetTimeZone','Europe/Paris',
    'ssrPity',jsonb_build_object(
      'opened',coalesce((select misses from public.decision_pack_ssr_pity where user_id=player),0),
      'target',14),$new$),
    (draw,
      $old$  rates jsonb:=public.decision_pack_drop_rates();$old$,
      $new$  rates jsonb:=public.decision_pack_drop_rates();
  pity_misses integer;
  offered_ssr_or_lr boolean := false;$new$),
    (draw,
      $old$  for position in 1..5 loop$old$,
      $new$  select coalesce((select misses from public.decision_pack_ssr_pity where user_id=player_id),0)
    into pity_misses;
  for position in 1..5 loop$new$),
    (draw,
      $old$    select * into selected_card from public.cards where rarete_base=rarities[rarity_index] and not event_only$old$,
      $new$    -- Roll all five slots normally. Only replace a fifth SR after thirteen misses.
    if position=5 and pity_misses=13 and not offered_ssr_or_lr and rarity_index=1 then
      rarity_index:=2;
    end if;
    offered_ssr_or_lr := offered_ssr_or_lr or rarity_index in (2,3);
    select * into selected_card from public.cards where rarete_base=rarities[rarity_index] and not event_only$new$),
    (draw,
      $old$  return public.decision_pack_cards(pack_id);$old$,
      $new$  insert into public.decision_pack_ssr_pity(user_id,misses)
    values(player_id,case when offered_ssr_or_lr then 0 else pity_misses+1 end)
    on conflict(user_id) do update set misses=excluded.misses;
  return public.decision_pack_cards(pack_id);$new$)
  ) as patches(routine, before_sql, after_sql)
  loop
    definition := replace(pg_get_functiondef(patch.routine::regprocedure), chr(13), '');
    if length(definition) - length(replace(definition,patch.before_sql,'')) <> length(patch.before_sql) then
      raise exception 'DECISION_PITY_DEFINITION_CHANGED: % (%)', patch.routine, patch.before_sql;
    end if;
    execute replace(definition, patch.before_sql, patch.after_sql);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
commit;

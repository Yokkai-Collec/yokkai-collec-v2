begin;
set local lock_timeout = '3s';

-- Keep legacy streaks up to 499 intact until the next eligible draw.
-- Only cap the displayed value so the client shows "next pack" for all of them.
do $migration$
declare
  draw constant text := 'public.open_regular_pack_for_kind(boolean,integer)';
  status_rpc constant text := 'public.get_regular_pack_status()';
  patch record;
  definition text;
begin
  for patch in select * from (values
    (status_rpc,
      $old$'opened',coalesce((select packs_without_lr from public.regular_pack_lr_pity where user_id = player),0),
      'target',500$old$,
      $new$'opened',least(449,coalesce((select packs_without_lr from public.regular_pack_lr_pity where user_id = player),0)),
      'target',450$new$),
    (draw,
      $old$    if position = 5 and pity_streak = 499 and not has_lr and rarity_index <> 5 then$old$,
      $new$    if position = 5 and not p_gold and pity_streak >= 449 and not has_lr and rarity_index <> 5 then$new$),
    (draw,
      $old$  insert into public.regular_pack_lr_pity (user_id, packs_without_lr)
    values (player_id, case when has_lr then 0 else pity_streak + 1 end)
    on conflict (user_id) do update set packs_without_lr = excluded.packs_without_lr;$old$,
      $new$  if not p_gold then
    insert into public.regular_pack_lr_pity (user_id, packs_without_lr)
      values (player_id, case when has_lr then 0 else pity_streak + 1 end)
      on conflict (user_id) do update set packs_without_lr = excluded.packs_without_lr;
  end if;$new$)
  ) as patches(routine, before_sql, after_sql)
  loop
    definition := replace(pg_get_functiondef(patch.routine::regprocedure), chr(13), '');
    if (length(definition) - length(replace(definition, patch.before_sql, ''))) <> length(patch.before_sql) then
      raise exception 'PITY_450_DEFINITION_CHANGED: %', patch.routine;
    end if;
    execute replace(definition, patch.before_sql, patch.after_sql);
  end loop;
end;
$migration$;

notify pgrst, 'reload schema';
commit;

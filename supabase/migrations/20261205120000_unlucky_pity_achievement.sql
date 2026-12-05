begin;
set local lock_timeout = '3s';

-- Secret, tiered consolation for players whose LR comes from the Regular Pack
-- pity. Each tier unlocks its own player title.
insert into public.player_title_catalog(id) values ('unlucky'), ('very_unlucky'), ('super_unlucky');
insert into public.achievement_catalogue(id,titre,description,condition_type,condition_value,condition_categorie,karas_reward,family_key,section,secret,pro_required) values
('unlucky-1','Unlucky','Reach the Regular Pack LR pity {target, plural, one {once} other {# times}}.','catalog_pity_reached',1,null,1000,'unlucky','secret',true,false),
('unlucky-3','Very Unlucky','Reach the Regular Pack LR pity {target, plural, one {once} other {# times}}.','catalog_pity_reached',3,null,2500,'unlucky','secret',true,false),
('unlucky-5','Super Unlucky','Reach the Regular Pack LR pity {target, plural, one {once} other {# times}}.','catalog_pity_reached',5,null,5000,'unlucky','secret',true,false);

-- Only the forced upgrade counts: a natural LR on the 500th pack is not a pity.
-- No backfill: past pity upgrades were not recorded.
do $migration$
declare
  definition text := replace(pg_get_functiondef('public.open_regular_pack_for_kind(boolean, integer)'::regprocedure), chr(13), '');
  before text := $old$    if position = 5 and pity_streak = 499 and not has_lr and rarity_index <> 5 then
      rarity_index := 5;$old$;
begin
  if (length(definition) - length(replace(definition, before, ''))) / length(before) <> 1 then
    raise exception 'UNLUCKY_PITY_DEFINITION_CHANGED';
  end if;
  execute replace(definition, before, before || $new$
      perform public.advance_player_progress(player_id, 'pity_reached', 1);
      insert into public.player_title_unlocks(user_id, title_id)
        select player_id, tier.title_id
        from (values (1, 'unlucky'), (3, 'very_unlucky'), (5, 'super_unlucky')) tier(target, title_id)
        where tier.target <= (select value from public.user_progress_counters where user_id = player_id and metric = 'pity_reached')
        on conflict do nothing;$new$);
end;
$migration$;

notify pgrst, 'reload schema';
commit;

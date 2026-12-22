begin;
set local lock_timeout = '5s';

-- December 23 is door 14. Keep its one-use credit separate from tree
-- milestones and from the regular bonus balance, just like the Gold Pack.
alter table public.christmas_advent_claims
  drop constraint christmas_advent_claims_granted_kind_check,
  drop constraint christmas_advent_claims_packs_remaining_check,
  add constraint christmas_advent_claims_granted_kind_check check (
    granted_kind in ('regular','decision','cosmetic','advent','karas','regular_lr','back','christmas')
    or (granted_kind='regular_ssr' and day=14 and packs_remaining<=1)
  ),
  add constraint christmas_advent_claims_packs_remaining_check check (
    packs_remaining>=0 and (packs_remaining=0 or granted_kind in ('regular','decision','regular_lr','regular_ssr'))
  );

do $migration$
declare patch record; src text;
begin
  for patch in select * from (values
    ('public.christmas_advent_rewards()',
      $old$(13, 'cosmetic',    1, 'violet_dusk')$old$,
      $new$(13, 'karas',    2000, null)$new$),
    ('public.christmas_advent_rewards()',
      $old$(14, 'cosmetic',    1, 'christmas_frame_lr')$old$,
      $new$(14, 'regular_ssr', 1, null)$new$),
    ('public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $old$reward.kind in ('regular', 'decision', 'regular_lr')$old$,
      $new$reward.kind in ('regular', 'decision', 'regular_lr', 'regular_ssr')$new$),
    ('public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $old$when 'regular_lr' then null;$old$,
      $new$when 'regular_lr', 'regular_ssr' then null;$new$),
    ('public.get_christmas_event()',
      $old$select jsonb_agg(case when c.milestone = 50 then 1 else 2 end order by c.milestone)
      from public.christmas_tree_milestone_claims c
      where c.user_id = player and c.regular_pack_pending$old$,
      $new$select jsonb_agg(packs.guarantee order by packs.guarantee)
      from (
        select case when c.milestone=50 then 1 else 2 end as guarantee
        from public.christmas_tree_milestone_claims c
        where c.user_id=player and c.regular_pack_pending
        union all
        select 1 from public.christmas_advent_claims c
        where c.user_id=player and c.day=14 and c.granted_kind='regular_ssr' and c.packs_remaining=1
      ) packs$new$),
    ('public.open_regular_pack_for_kind(boolean,integer)',
      $old$if not found then raise exception 'PACK_NOT_READY'; end if;
    source_name := 'christmas_tree';$old$,
      $new$if found then
      source_name := 'christmas_tree';
    elsif p_tree_ssrs = 1 and public.take_christmas_pack_credit(player_id, 'regular_ssr') then
      source_name := 'christmas_advent';
    else
      raise exception 'PACK_NOT_READY';
    end if;$new$)
  ) as patches(signature,needle,replacement)
  loop
    src := replace(pg_get_functiondef(patch.signature::regprocedure),chr(13),'');
    if length(src)-length(replace(src,patch.needle,'')) <> length(patch.needle) then
      raise exception 'Unexpected Advent definition for %',patch.signature;
    end if;
    execute replace(src,patch.needle,patch.replacement);
  end loop;
end;
$migration$;

commit;

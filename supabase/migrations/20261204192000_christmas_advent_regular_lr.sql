begin;

alter table public.christmas_advent_claims
  drop constraint christmas_advent_claims_granted_kind_check,
  drop constraint christmas_advent_claims_check,
  add constraint christmas_advent_claims_granted_kind_check
    check (granted_kind in ('regular', 'decision', 'cosmetic', 'advent', 'karas', 'regular_lr')),
  add constraint christmas_advent_claims_packs_remaining_check
    check (packs_remaining >= 0 and (packs_remaining = 0 or granted_kind in ('regular', 'decision', 'regular_lr')));

-- Convert any unopened day 15 reward into a Regular Pack credit.
with unopened as (
  delete from public.christmas_packs
  where kind = 'advent' and opened_cards is null
  returning user_id
), converted as (
  update public.christmas_advent_claims c
  set granted_kind = 'regular_lr', packs_remaining = 1
  where c.day = 15 and exists (select 1 from unopened p where p.user_id = c.user_id)
  returning c.user_id
)
update public.user_profiles p
set bonus_regular_packs = p.bonus_regular_packs + 1
from converted c
where p.user_id = c.user_id;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.christmas_advent_rewards()',
      $old$(15, 'advent',   1, null)$old$,
      $new$(15, 'regular_lr', 1, null)$new$
    ),
    (
      'public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $old$reward.kind in ('regular', 'decision')$old$,
      $new$reward.kind in ('regular', 'decision', 'regular_lr')$new$
    ),
    (
      'public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $old$  when 'regular' then$old$,
      $new$  when 'regular', 'regular_lr' then$new$
    ),
    (
      'public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $old$  when 'advent' then
    insert into public.christmas_packs(user_id, kind, request_id) values(p_player, 'advent', p_request);
$old$,
      ''
    ),
    (
      'public.open_regular_pack()',
      $old$  tree_milestone integer;$old$,
      $new$  tree_milestone integer;
  guaranteed_lr boolean := false;$new$
    ),
    (
      'public.open_regular_pack()',
      $old$  elsif bonus>0 and public.take_christmas_pack_credit(player_id, 'regular') then
    source_name:='christmas_advent';$old$,
      $new$  elsif bonus>0 and public.take_christmas_pack_credit(player_id, 'regular_lr') then
    source_name:='christmas_advent';
    guaranteed_lr := true;
  elsif bonus>0 and public.take_christmas_pack_credit(player_id, 'regular') then
    source_name:='christmas_advent';$new$
    ),
    (
      'public.open_regular_pack()',
      $old$    if position <= guaranteed_ssr_count then
      rarity_index := 4;$old$,
      $new$    if position = 1 and guaranteed_lr then
      rarity_index := 5;
    elsif position <= guaranteed_ssr_count then
      rarity_index := 4;$new$
    )
  ) as patches(signature, old_sql, new_sql)
  loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas Advent LR patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

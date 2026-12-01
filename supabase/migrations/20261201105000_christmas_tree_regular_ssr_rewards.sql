begin;

alter table public.christmas_tree_milestone_claims
  add column regular_pack_pending boolean not null default false
  check (not regular_pack_pending or milestone in (50, 75));

alter table public.regular_pack_openings
  drop constraint regular_pack_openings_source_check,
  add constraint regular_pack_openings_source_check check (
    source in ('referral_reward', 'legacy_bonus', 'timed', 'maintenance_compensation', 'christmas_advent', 'christmas_tree')
  );

-- Move unopened rewards into the Regular Pack reserve. Keep the results of openings already made.
with old_packs as (
  delete from public.christmas_packs
  where kind in ('tree_ssr', 'tree_double_ssr') and opened_cards is null
  returning user_id, case when kind = 'tree_ssr' then 50 else 75 end as milestone
), converted as (
  update public.christmas_tree_milestone_claims c
  set regular_pack_pending = true
  from old_packs p
  where (c.user_id, c.milestone) = (p.user_id, p.milestone)
  returning c.user_id
)
update public.user_profiles p
set bonus_regular_packs = p.bonus_regular_packs + rewards.quantity
from (select user_id, count(*)::integer as quantity from converted group by user_id) rewards
where p.user_id = rewards.user_id;

create or replace function public.claim_christmas_tree_milestone(p_player uuid, p_milestone integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if p_milestone is null or p_milestone not in (25, 50, 75) then
    raise exception 'CHRISTMAS_INVALID_REQUEST';
  end if;
  if not exists (
    select 1 from public.christmas_event
      where singleton and tree_total::bigint * 100 >= tree_goal::bigint * p_milestone
  ) then
    raise exception 'CHRISTMAS_TREE_LOCKED';
  end if;

  -- Match the lock order of open_regular_pack when publishing a pack credit.
  perform 1 from public.user_profiles where user_id = p_player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;

  insert into public.christmas_tree_milestone_claims(user_id, milestone, regular_pack_pending)
    values (p_player, p_milestone, p_milestone in (50, 75)) on conflict do nothing;
  if not found then return; end if;

  if p_milestone = 25 then
    insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
      select p_player, id, 0, 1 from public.card_cosmetic_offers
      where id = 'showcase_frost_ssr' and kind = 'animation'
      on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;
    if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  else
    update public.user_profiles set bonus_regular_packs = bonus_regular_packs + 1
      where user_id = p_player;
  end if;
end;
$$;

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.open_regular_pack()'::regprocedure), chr(13), '');
  patch record;
begin
  for patch in select * from (values
    (
      $old$  opening_id uuid:=gen_random_uuid();$old$,
      $new$  opening_id uuid:=gen_random_uuid();
  tree_milestone integer;
  guaranteed_ssr_count integer := 0;
  guaranteed_ssrs uuid[] := '{}';$new$
    ),
    (
      $old$  if bonus>0 and exists(select 1 from public.maintenance_pack_grants where user_id=player_id and regular_remaining>0) then$old$,
      $new$  if bonus > 0 then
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
    guaranteed_ssr_count := case when tree_milestone = 50 then 1 else 2 end;
    guaranteed_ssrs := array(
      select id from public.cards where rarete_base = 'SSR' and not event_only
      order by random() limit guaranteed_ssr_count
    );
    if cardinality(guaranteed_ssrs) <> guaranteed_ssr_count then
      raise exception 'CATALOGUE_INCOMPLETE';
    end if;
  elsif bonus>0 and exists(select 1 from public.maintenance_pack_grants where user_id=player_id and regular_remaining>0) then$new$
    ),
    (
      $old$    roll:=random();
    if not boosted then$old$,
      $new$    roll:=random();
    if position <= guaranteed_ssr_count then
      rarity_index := 4;
    elsif not boosted then$new$
    ),
    (
      $old$    select * into selected_card from public.cards where rarete_base=rarities[rarity_index] and not event_only
      order by id offset floor(random()*pool_sizes[rarity_index])::bigint limit 1;$old$,
      $new$    if position <= guaranteed_ssr_count then
      select * into strict selected_card from public.cards where id = guaranteed_ssrs[position];
    else
      select * into selected_card from public.cards where rarete_base=rarities[rarity_index] and not event_only
        order by id offset floor(random()*pool_sizes[rarity_index])::bigint limit 1;
    end if;$new$
    )
  ) as patches(old_sql, new_sql)
  loop
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Regular SSR reward patch missing: %', patch.old_sql;
    end if;
    definition := replace(definition, patch.old_sql, patch.new_sql);
  end loop;
  execute definition;
end $patch$;

notify pgrst, 'reload schema';
commit;

begin;

alter table public.christmas_advent_claims
  drop constraint christmas_advent_claims_granted_kind_check,
  add constraint christmas_advent_claims_granted_kind_check check (
    granted_kind in ('regular', 'decision', 'cosmetic', 'advent', 'karas', 'regular_lr', 'back', 'christmas')
  );

alter table public.christmas_packs
  add column advent_gift boolean not null default false,
  add constraint christmas_packs_advent_gift_check check (
    not advent_gift or (kind = 'christmas' and free_day is null)
  );

create or replace function public.christmas_purchased_on(p_player uuid, p_day date) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from public.christmas_packs
  where user_id = p_player and kind = 'christmas' and free_day is null and not advent_gift
    and granted_at >= public.christmas_reset_at(p_day)
    and granted_at < public.christmas_reset_at(p_day + 1);
$$;

create or replace function public.christmas_advent_rewards()
returns table(day integer, kind text, quantity integer, cosmetic_id text)
language sql immutable set search_path = '' as $$
  values
    (1,  'regular',    10, null),
    (2,  'cosmetic',    1, 'showcase_frost_ssr'),
    (3,  'decision',    2, null),
    (4,  'regular',     2, null),
    (5,  'karas',     500, null),
    (6,  'christmas',   2, null),
    (7,  'cosmetic',    1, 'showcase_sakura_ssr'),
    (8,  'regular_bundle', 5, null),
    (9,  'cosmetic',    1, 'frame_halo_red_lr'),
    (10, 'karas',    1000, null),
    (11, 'back',        1, null),
    (12, 'cosmetic',    1, 'showcase_vhs_lr'),
    (13, 'cosmetic',    1, 'violet_dusk'),
    (14, 'karas',    1500, null),
    (15, 'regular_lr',  1, null);
$$;

create or replace function public.claim_christmas_advent_gift(p_player uuid, p_day integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
declare
  reward record;
  bundle_karas constant integer := 500;
begin
  select * into strict reward from public.christmas_advent_rewards() r where r.day = p_day;
  -- Match the lock order of pack openings and cosmetic purchases.
  perform 1 from public.user_profiles where user_id = p_player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;

  if exists (
    select 1 from public.christmas_advent_claims c
    where c.user_id = p_player and c.day = p_day and c.granted_reward is not null
  ) then return; end if;

  if reward.kind = 'back' then
    select o.id into reward.cosmetic_id
    from public.card_cosmetic_offers o
    where o.kind = 'back' and o.for_sale and not o.event_only and o.id <> 'christmas_star'
      and not exists (
        select 1 from public.card_cosmetic_purchases p
        where p.user_id = p_player and p.cosmetic_id = o.id
      )
    order by random()
    limit 1;

    if not found then
      reward.kind := 'karas';
      reward.quantity := 1200;
    end if;
  end if;

  insert into public.christmas_advent_claims as claims
    (user_id, day, granted_kind, packs_remaining, karas_claimed, granted_reward)
  values (
    p_player, p_day, case when reward.kind = 'regular_bundle' then 'regular' else reward.kind end,
    case when reward.kind in ('regular', 'decision', 'regular_lr', 'regular_bundle') then reward.quantity else 0 end,
    reward.kind = 'karas',
    jsonb_build_object('kind', reward.kind, 'quantity', reward.quantity, 'cosmeticId', reward.cosmetic_id)
      || case when reward.kind = 'regular_bundle' then jsonb_build_object('karas', bundle_karas) else '{}'::jsonb end
  )
  on conflict (user_id, day) do update set
    granted_kind = excluded.granted_kind,
    packs_remaining = excluded.packs_remaining,
    karas_claimed = excluded.karas_claimed,
    granted_reward = excluded.granted_reward
  where claims.granted_kind is null and not claims.karas_claimed
    and claims.granted_reward is null and excluded.day < 15;
  if not found then return; end if;

  case reward.kind
  when 'regular', 'regular_lr', 'regular_bundle' then
    update public.user_profiles set bonus_regular_packs = bonus_regular_packs + reward.quantity
      where user_id = p_player;
    if reward.kind = 'regular_bundle' then
      perform public.credit_karas(p_player, bundle_karas);
    end if;
  when 'decision' then
    -- The Decision Pack status and opening read pack credits from these claims.
    null;
  when 'christmas' then
    -- The claim guards retries. The packs use IDs independent from purchase requests.
    insert into public.christmas_packs(user_id, kind, request_id, advent_gift)
      select p_player, 'christmas', gen_random_uuid(), true from generate_series(1, reward.quantity);
  when 'karas' then
    perform public.credit_karas(p_player, reward.quantity);
  when 'cosmetic' then
    insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
      select p_player, id, 0, reward.quantity from public.card_cosmetic_offers
      where id = reward.cosmetic_id and kind in ('animation', 'filter')
      on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;
    if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  when 'back' then
    insert into public.card_cosmetic_purchases(user_id, cosmetic_id, price_paid, quantity)
      values (p_player, reward.cosmetic_id, 0, 1)
      on conflict (user_id, cosmetic_id) do nothing;
    if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  end case;
end;
$$;

notify pgrst, 'reload schema';
commit;

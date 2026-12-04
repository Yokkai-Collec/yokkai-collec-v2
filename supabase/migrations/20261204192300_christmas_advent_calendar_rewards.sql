begin;

alter table public.christmas_advent_claims
  drop constraint christmas_advent_claims_granted_kind_check,
  add constraint christmas_advent_claims_granted_kind_check
    check (granted_kind in ('regular', 'decision', 'cosmetic', 'advent', 'karas', 'regular_lr', 'back')),
  add column granted_reward jsonb;

-- Keep the reward already received, even when the schedule or pack balance changes.
update public.christmas_advent_claims c
set granted_reward = jsonb_build_object(
  'kind', case when c.karas_claimed then 'karas' else coalesce(c.granted_kind, r.kind) end,
  'quantity', case when c.day = 11 and c.granted_kind = 'regular' and not c.karas_claimed then 3 else r.quantity end,
  'cosmeticId', r.cosmetic_id
)
from public.christmas_advent_rewards() r
where r.day = c.day and (c.granted_kind is not null or c.karas_claimed or c.day = 15);

create or replace function public.christmas_advent_rewards()
returns table(day integer, kind text, quantity integer, cosmetic_id text)
language sql immutable set search_path = '' as $$
  values
    (1,  'regular',   10, null),
    (2,  'cosmetic',   1, 'showcase_frost_ssr'),
    (3,  'decision',   1, null),
    (4,  'regular',    2, null),
    (5,  'karas',    500, null),
    (6,  'decision',   1, null),
    (7,  'cosmetic',   1, 'showcase_sakura_ssr'),
    (8,  'regular',    2, null),
    (9,  'cosmetic',   1, 'frame_halo_red_lr'),
    (10, 'karas',   1000, null),
    (11, 'back',       1, null),
    (12, 'cosmetic',   1, 'showcase_vhs_lr'),
    (13, 'decision',   1, null),
    (14, 'regular',    4, null),
    (15, 'regular_lr', 1, null);
$$;

create or replace function public.claim_christmas_advent_gift(p_player uuid, p_day integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
declare reward record;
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
    p_player, p_day, reward.kind,
    case when reward.kind in ('regular', 'decision', 'regular_lr') then reward.quantity else 0 end,
    reward.kind = 'karas',
    jsonb_build_object('kind', reward.kind, 'quantity', reward.quantity, 'cosmeticId', reward.cosmetic_id)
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
  when 'regular', 'regular_lr' then
    update public.user_profiles set bonus_regular_packs = bonus_regular_packs + reward.quantity
      where user_id = p_player;
  when 'decision' then
    -- The Decision Pack status and opening read pack credits from these claims.
    null;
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

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.get_christmas_event()'::regprocedure), chr(13), '');
  previous_gifts constant text := $before$    'gifts', (
      select jsonb_agg(jsonb_build_object('day', r.day, 'claimed', claim.opened)
        || case when claim.opened then jsonb_build_object('reward',
          jsonb_build_object('kind', r.kind, 'quantity', r.quantity, 'cosmeticId', r.cosmetic_id))
          else '{}'::jsonb end order by r.day)
      from public.christmas_advent_rewards() r
      left join public.christmas_advent_claims c on c.user_id = player and c.day = r.day
      cross join lateral (select case
        when r.kind = 'karas' then coalesce(c.karas_claimed, false)
        else c.granted_kind is not null or (r.day = 15 and c.day is not null)
      end as opened) claim
    ),$before$;
  claimed_gifts constant text := $after$    'gifts', (
      select jsonb_agg(jsonb_build_object('day', r.day, 'claimed', c.granted_reward is not null)
        || case when c.granted_reward is not null then jsonb_build_object('reward', c.granted_reward)
          else '{}'::jsonb end order by r.day)
      from public.christmas_advent_rewards() r
      left join public.christmas_advent_claims c on c.user_id = player and c.day = r.day
    ),$after$;
begin
  if strpos(definition, previous_gifts) = 0 then
    raise exception 'Christmas Advent reward receipt patch missing in get_christmas_event';
  end if;
  execute replace(definition, previous_gifts, claimed_gifts);
end $patch$;

notify pgrst, 'reload schema';
commit;

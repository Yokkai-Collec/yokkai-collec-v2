begin;

-- Keep pre-change claims. Days 1–14 can grant their new reward once, while a
-- previously opened day 15 continues to count as claimed.
alter table public.christmas_advent_claims
  add column granted_kind text check (granted_kind in ('regular', 'decision', 'cosmetic', 'advent')),
  add column packs_remaining integer not null default 0
    check (packs_remaining >= 0 and (packs_remaining = 0 or granted_kind in ('regular', 'decision')));

alter table public.card_cosmetic_purchases
  drop constraint card_cosmetic_purchases_price_paid_check,
  add constraint card_cosmetic_purchases_price_paid_check check (price_paid >= 0);

alter table public.regular_pack_openings
  drop constraint regular_pack_openings_source_check,
  add constraint regular_pack_openings_source_check check (
    source in ('referral_reward', 'legacy_bonus', 'timed', 'maintenance_compensation', 'christmas_advent')
  );

create function public.christmas_advent_rewards()
returns table(day integer, kind text, quantity integer, cosmetic_id text)
language sql immutable set search_path = '' as $$
  values
    (1,  'regular',  2, null),
    (2,  'cosmetic', 1, 'showcase_frost_ssr'),
    (3,  'decision', 1, null),
    (4,  'regular',  2, null),
    (5,  'cosmetic', 1, 'showcase_sparkles_ssr'),
    (6,  'decision', 1, null),
    (7,  'cosmetic', 1, 'showcase_sakura_ssr'),
    (8,  'regular',  2, null),
    (9,  'cosmetic', 1, 'frame_halo_red_lr'),
    (10, 'decision', 1, null),
    (11, 'regular',  3, null),
    (12, 'cosmetic', 1, 'showcase_vhs_lr'),
    (13, 'decision', 1, null),
    (14, 'regular',  4, null),
    (15, 'advent',   1, null);
$$;

create function public.claim_christmas_advent_gift(p_player uuid, p_day integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
declare reward record;
begin
  select * into strict reward from public.christmas_advent_rewards() r where r.day = p_day;
  -- Match the lock order of pack openings and cosmetic purchases.
  perform 1 from public.user_profiles where user_id = p_player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;

  insert into public.christmas_advent_claims as claims(user_id, day, granted_kind, packs_remaining)
    values (p_player, p_day, reward.kind,
      case when reward.kind in ('regular', 'decision') then reward.quantity else 0 end)
    on conflict (user_id, day) do update
      set granted_kind = excluded.granted_kind, packs_remaining = excluded.packs_remaining
      where claims.granted_kind is null and excluded.day < 15;
  if not found then return; end if;

  case reward.kind
  when 'regular' then
    update public.user_profiles set bonus_regular_packs = bonus_regular_packs + reward.quantity
      where user_id = p_player;
  when 'decision' then
    -- The Decision Pack status and opening read pack credits from these claims.
    null;
  when 'cosmetic' then
    insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
      select p_player, id, 0, reward.quantity from public.card_cosmetic_offers
      where id = reward.cosmetic_id and kind in ('animation', 'filter')
      on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;
    if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  when 'advent' then
    insert into public.christmas_packs(user_id, kind, request_id) values(p_player, 'advent', p_request);
  end case;
end;
$$;

create function public.christmas_decision_pack_balance(p_player uuid) returns integer
language sql stable set search_path = '' as $$
  select coalesce(sum(c.packs_remaining), 0)::integer from public.christmas_advent_claims c
  where c.user_id = p_player and c.granted_kind = 'decision';
$$;

-- The caller holds the player profile lock throughout credit selection and consumption.
create function public.take_christmas_pack_credit(p_player uuid, p_kind text) returns boolean
language plpgsql set search_path = '' as $$
begin
  update public.christmas_advent_claims c set packs_remaining = c.packs_remaining - 1
  where c.user_id = p_player and c.day = (
    select first.day from public.christmas_advent_claims first
    where first.user_id = p_player and first.granted_kind = p_kind and first.packs_remaining > 0
    order by first.day limit 1
  );
  return found;
end;
$$;

revoke all on function public.christmas_advent_rewards(), public.claim_christmas_advent_gift(uuid, integer, uuid),
  public.christmas_decision_pack_balance(uuid), public.take_christmas_pack_credit(uuid, text)
  from public, anon, authenticated, service_role;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_christmas_event()',
      $before$    'gifts', (select jsonb_agg(jsonb_build_object(
      'day', d, 'karas', public.christmas_gift_amount(d),
      'claimed', exists(select 1 from public.christmas_advent_claims c where c.user_id = player and c.day = d)
    ) order by d) from generate_series(1, 15) d),$before$,
      $after$    'gifts', (
      select jsonb_agg(jsonb_build_object('day', r.day, 'claimed', claim.opened)
        || case when claim.opened then jsonb_build_object('reward',
          jsonb_build_object('kind', r.kind, 'quantity', r.quantity, 'cosmeticId', r.cosmetic_id))
          else '{}'::jsonb end order by r.day)
      from public.christmas_advent_rewards() r
      left join public.christmas_advent_claims c on c.user_id = player and c.day = r.day
      cross join lateral (select c.granted_kind is not null or (r.day = 15 and c.day is not null) as opened) claim
    ),$after$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $before$    insert into public.christmas_advent_claims(user_id, day) values(player, p_value) on conflict do nothing;
    if found then
      if p_value = 15 then
        insert into public.christmas_packs(user_id, kind, request_id) values(player, 'advent', p_request);
      else
        perform public.credit_karas(player, public.christmas_gift_amount(p_value));
      end if;
    end if;$before$,
      $after$    perform public.claim_christmas_advent_gift(player, p_value, p_request);$after$
    ),
    (
      'public.open_regular_pack()',
      $before$    source_name:='maintenance_compensation';
  elsif bonus>0 then$before$,
      $after$    source_name:='maintenance_compensation';
  elsif bonus>0 and public.take_christmas_pack_credit(player_id, 'regular') then
    source_name:='christmas_advent';
  elsif bonus>0 then$after$
    ),
    (
      'public.get_decision_pack_status()',
      $before$select coalesce((select decision_remaining from public.maintenance_pack_grants where user_id=player),0) into bonus;$before$,
      $after$select coalesce((select decision_remaining from public.maintenance_pack_grants where user_id=player),0)
    + public.christmas_decision_pack_balance(player) into bonus;$after$
    ),
    (
      'public.open_decision_pack()',
      $before$select coalesce((select decision_remaining from public.maintenance_pack_grants where user_id=player_id),0) into bonus;$before$,
      $after$select coalesce((select decision_remaining from public.maintenance_pack_grants where user_id=player_id),0)
    + public.christmas_decision_pack_balance(player_id) into bonus;$after$
    ),
    (
      'public.open_decision_pack()',
      $before$if bonus>0 then
    update public.maintenance_pack_grants set decision_remaining=decision_remaining-1 where user_id=player_id;$before$,
      $after$if bonus>0 and not public.take_christmas_pack_credit(player_id, 'decision') then
    update public.maintenance_pack_grants set decision_remaining=decision_remaining-1 where user_id=player_id;$after$
    ),
    (
      'public.transfer_auction_card_cosmetics(uuid,uuid,uuid,jsonb)',
      $before$greatest(1, purchase.price_paid / purchase.quantity)$before$,
      $after$purchase.price_paid / purchase.quantity$after$
    ),
    (
      'public.transfer_auction_card_cosmetics(uuid,uuid,uuid,jsonb)',
      $before$greatest(1, purchase.price_paid - copy_cost)$before$,
      $after$purchase.price_paid - copy_cost$after$
    )
  ) as patches(signature, old_sql, new_sql)
  loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas Advent patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end $patch$;

drop function public.christmas_gift_amount(integer);
notify pgrst, 'reload schema';
commit;

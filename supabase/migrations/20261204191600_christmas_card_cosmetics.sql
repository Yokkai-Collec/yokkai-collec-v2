begin;
set local lock_timeout = '3s';

alter table public.card_cosmetic_offers
  add column if not exists event_only boolean not null default false;

insert into public.card_cosmetic_offers(id, kind, price, for_sale, event_only)
values
  ('christmas_frame_ssr', 'animation', 2000, true, true),
  ('christmas_frame_lr', 'animation', 2500, true, true)
on conflict (id) do update set price = excluded.price;

create or replace function public.get_card_cosmetic_shop() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  balance integer;
  member_pro boolean;
  today date := (statement_timestamp() at time zone 'Europe/Paris')::date;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  select p.karas_balance into balance from public.user_profiles p where p.user_id = player;
  if not found then raise exception 'PROFILE_MISSING'; end if;

  member_pro := public.billing_has_game_pro(player);

  return jsonb_build_object(
    'balance', balance,
    'invocationBack', (select b.cosmetic_id from public.invocation_card_backs b where b.user_id = player),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', o.id, 'kind', o.kind, 'price', priced.unit_price,
        'quantity', coalesce(p.quantity, 0),
        'available', coalesce(p.quantity, 0) - (
          select count(*) from public.card_cosmetic_equipment e
          where e.user_id = player and e.cosmetic_id = o.id
        )
      ) || case when priced.unit_price < o.price
        then jsonb_build_object('regularPrice', o.price)
        else '{}'::jsonb end
        || case when o.event_only and season.ends_on is not null
          then jsonb_build_object('saleEndsAt', season.ends_on::timestamp at time zone 'Europe/Paris')
          else '{}'::jsonb end order by o.kind, priced.unit_price, o.id)
      from public.card_cosmetic_offers o
      cross join lateral (select public.cosmetic_unit_price(o.price, o.kind, member_pro) as unit_price) priced
      left join public.card_cosmetic_purchases p on p.cosmetic_id = o.id and p.user_id = player
      left join public.christmas_event season on o.event_only and season.singleton
        and today >= season.starts_on and today < season.ends_on
      where (o.for_sale and (not o.event_only or season.ends_on is not null))
        or (o.kind = 'back' and p.cosmetic_id is not null)
    ), '[]'::jsonb)
  );
end;
$$;

create or replace function public.buy_card_cosmetic(
  p_cosmetic_id text, p_expected_price integer, p_quantity integer, p_request uuid
) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  item_price integer;
  item_kind text;
  item_event_only boolean;
  balance integer;
  total bigint;
  previous_order public.card_cosmetic_orders%rowtype;
  today date;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_quantity is null or p_quantity <= 0 or p_request is null then
    raise exception 'INVALID_COSMETIC_QUANTITY';
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text, 0));
  if exists(select 1 from public.account_deletion_log where user_id = player) then raise exception 'ACCOUNT_DELETED'; end if;

  select p.karas_balance into balance from public.user_profiles p where p.user_id = player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  perform public.assert_player_not_banned();

  select * into previous_order from public.card_cosmetic_orders
  where user_id = player and request_id = p_request;
  if found then
    if (previous_order.cosmetic_id, previous_order.unit_price, previous_order.quantity)
      is distinct from (p_cosmetic_id, p_expected_price, p_quantity) then
      raise exception 'COSMETIC_REQUEST_MISMATCH';
    end if;
    return public.get_card_cosmetic_shop();
  end if;

  select price, kind, event_only into item_price, item_kind, item_event_only
  from public.card_cosmetic_offers where id = p_cosmetic_id and for_sale for share;
  if not found then raise exception 'COSMETIC_UNAVAILABLE'; end if;
  today := (clock_timestamp() at time zone 'Europe/Paris')::date;
  if item_event_only and not exists (
    select 1 from public.christmas_event e
    where e.singleton and today >= e.starts_on and today < e.ends_on
  ) then
    raise exception 'COSMETIC_UNAVAILABLE';
  end if;
  item_price := public.cosmetic_unit_price(item_price, item_kind,
    case when item_kind in ('animation', 'filter') then public.billing_has_game_pro(player) else false end);
  if p_expected_price is distinct from item_price then raise exception 'COSMETIC_PRICE_CHANGED'; end if;
  if item_kind = 'back' then
    if p_quantity <> 1 then raise exception 'INVALID_COSMETIC_QUANTITY'; end if;
    if exists (select 1 from public.card_cosmetic_purchases
      where user_id = player and cosmetic_id = p_cosmetic_id)
    then raise exception 'COSMETIC_ALREADY_OWNED'; end if;
  end if;
  total := item_price::bigint * p_quantity;
  if total > balance then raise exception 'INSUFFICIENT_KARAS'; end if;

  perform public.debit_karas(player, total::integer);
  insert into public.card_cosmetic_purchases as inventory (user_id, cosmetic_id, price_paid, quantity)
    values (player, p_cosmetic_id, total, p_quantity)
    on conflict (user_id, cosmetic_id) do update
      set quantity = inventory.quantity + excluded.quantity,
          price_paid = inventory.price_paid + excluded.price_paid;
  insert into public.card_cosmetic_orders (user_id, request_id, cosmetic_id, quantity, unit_price)
    values (player, p_request, p_cosmetic_id, p_quantity, item_price);
  return public.get_card_cosmetic_shop();
end;
$$;

create or replace function public.can_equip_card_cosmetic(
  p_cosmetic_id text, p_rarity public.card_rarity, p_is_evolved boolean
) returns boolean
language sql immutable strict set search_path = '' as $$
  select case
    when p_cosmetic_id = 'silver_screen' then p_rarity = 'SSR'
    when p_cosmetic_id = 'violet_dusk' then p_rarity = 'LR'
    when p_cosmetic_id = 'infinity_lightning'
      or starts_with(p_cosmetic_id, 'infinity_lightning_')
      or starts_with(p_cosmetic_id, 'infinity_reflection_')
      then p_is_evolved and p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    when p_cosmetic_id ~ '^christmas_frame_(ssr|lr)$'
      then p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    when p_cosmetic_id ~ '^(burned_card|showcase_vhs|showcase_sakura|showcase_love|showcase_sparkles|showcase_frost|showcase_rain|cracked_glass|showcase_embers|showcase_cyber|frame_halo(_(blue|violet|red|gold|green|black))?)_(ssr|lr)$'
      then p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    else true
  end;
$$;

notify pgrst, 'reload schema';
commit;

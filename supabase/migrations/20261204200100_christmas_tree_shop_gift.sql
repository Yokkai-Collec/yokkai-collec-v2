begin;
set local lock_timeout = '5s';

alter table public.christmas_tree_milestone_claims
  add column shop_gift_cosmetic_id text references public.card_cosmetic_offers(id),
  add constraint christmas_tree_shop_gift_milestone
    check (shop_gift_cosmetic_id is null or milestone = 25);

create function public.christmas_tree_shop_gift_unlocked() returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.christmas_event e
    where e.singleton and e.tree_total::bigint * 4 >= e.tree_goal
      and public.christmas_day(statement_timestamp()) >= e.starts_on
      and public.christmas_day(statement_timestamp()) < e.ends_on
  );
$$;

create function public.get_christmas_tree_shop_gift_offers() returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if not public.christmas_tree_shop_gift_unlocked() or exists (
    select 1 from public.christmas_tree_milestone_claims c
    where c.user_id = player and c.milestone = 25
  ) then return array[]::text[]; end if;

  return array(
    select o.id from public.card_cosmetic_offers o
    where o.for_sale and not o.event_only and (o.kind <> 'back' or not exists (
      select 1 from public.card_cosmetic_purchases p
      where p.user_id = player and p.cosmetic_id = o.id
    ))
    order by o.id
  );
end;
$$;

create function public.claim_christmas_tree_shop_gift(p_cosmetic_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  previous_gift text;
  item_kind text;
begin
  -- Match the lock order of regular shop purchases before reading inventory.
  perform 1 from public.user_profiles where user_id = player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;

  select c.shop_gift_cosmetic_id into previous_gift
  from public.christmas_tree_milestone_claims c where c.user_id = player and c.milestone = 25;
  if found then
    if previous_gift is not null and previous_gift = p_cosmetic_id then
      return public.get_card_cosmetic_shop();
    end if;
    raise exception 'CHRISTMAS_TREE_GIFT_ALREADY_CLAIMED';
  end if;
  if not public.christmas_tree_shop_gift_unlocked() then raise exception 'CHRISTMAS_TREE_LOCKED'; end if;

  select o.kind into item_kind from public.card_cosmetic_offers o
  where o.id = p_cosmetic_id and o.for_sale and not o.event_only for share;
  if not found then raise exception 'COSMETIC_UNAVAILABLE'; end if;
  if item_kind = 'back' and exists (
    select 1 from public.card_cosmetic_purchases p where p.user_id = player and p.cosmetic_id = p_cosmetic_id
  ) then raise exception 'COSMETIC_ALREADY_OWNED'; end if;

  insert into public.christmas_tree_milestone_claims(user_id, milestone, shop_gift_cosmetic_id)
    values (player, 25, p_cosmetic_id);
  insert into public.christmas_tree_reward_receipts(user_id, milestone) values (player, 25);
  insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
    values (player, p_cosmetic_id, 0, 1)
    on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + 1
    where item_kind <> 'back';
  if not found then raise exception 'COSMETIC_ALREADY_OWNED'; end if;
  return public.get_card_cosmetic_shop();
end;
$$;

create or replace function public.claim_christmas_tree_milestone(p_player uuid, p_milestone integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if p_milestone is null or p_milestone not in (50, 75) then
    raise exception 'CHRISTMAS_INVALID_REQUEST';
  end if;
  if not exists (
    select 1 from public.christmas_event
      where singleton and tree_total::bigint * 100 >= tree_goal::bigint * p_milestone
  ) then raise exception 'CHRISTMAS_TREE_LOCKED'; end if;
  if not public.christmas_has_verified_discord(p_player) then
    raise exception 'CHRISTMAS_DISCORD_REQUIRED';
  end if;

  perform 1 from public.user_profiles where user_id = p_player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  insert into public.christmas_tree_milestone_claims(user_id, milestone, regular_pack_pending)
    values (p_player, p_milestone, true) on conflict do nothing;
end;
$$;

do $migration$
declare
  definition text := replace(pg_get_functiondef('public.sync_christmas_tree_rewards(integer)'::regprocedure), chr(13), '');
  old_loop text := 'for reached_milestone in 25..75 by 25 loop';
  old_gate text := 'if (reached_milestone = 25 or discord_verified)';
begin
  if strpos(definition, old_loop) = 0 or strpos(definition, old_gate) = 0 then
    raise exception 'Christmas tree automatic reward patch missing';
  end if;
  execute replace(replace(definition, old_loop, 'for reached_milestone in 50..75 by 25 loop'), old_gate, 'if discord_verified');
end;
$migration$;

revoke all on function public.christmas_tree_shop_gift_unlocked(), public.get_christmas_tree_shop_gift_offers(),
  public.claim_christmas_tree_shop_gift(text) from public, anon, authenticated, service_role;
grant execute on function public.get_christmas_tree_shop_gift_offers(), public.claim_christmas_tree_shop_gift(text)
  to authenticated;

notify pgrst, 'reload schema';
commit;

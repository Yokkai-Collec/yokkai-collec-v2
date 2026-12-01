begin;

create table public.christmas_event (
  singleton boolean primary key default true check (singleton),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on + 15),
  tree_goal integer not null check (tree_goal > 0),
  tree_total integer not null default 0 check (tree_total between 0 and tree_goal)
);
create table public.christmas_advent_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  day integer not null check (day between 1 and 15),
  primary key(user_id, day)
);
create table public.christmas_tree_contributions (
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  amount integer not null check (amount > 0),
  primary key(user_id, request_id)
);
create table public.christmas_packs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('christmas', 'advent', 'tree')),
  request_id uuid not null,
  granted_at timestamptz not null default now(),
  opened_cards jsonb,
  unique(user_id, kind, request_id)
);
create unique index christmas_unique_reward_pack
  on public.christmas_packs(user_id, kind) where kind <> 'christmas';

alter table public.christmas_event enable row level security;
alter table public.christmas_advent_claims enable row level security;
alter table public.christmas_tree_contributions enable row level security;
alter table public.christmas_packs enable row level security;
revoke all on public.christmas_event, public.christmas_advent_claims,
  public.christmas_tree_contributions, public.christmas_packs
  from public, anon, authenticated, service_role;

create function public.christmas_gift_amount(p_day integer) returns integer
language sql immutable set search_path = '' as $$
  select (array[100,150,100,200,150,250,100,200,150,250,200,250,300,500,0])[p_day];
$$;

create function public.get_christmas_event() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  today date := (statement_timestamp() at time zone 'Europe/Paris')::date;
  season public.christmas_event%rowtype;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into season from public.christmas_event where singleton;
  if not found then return null; end if;
  return jsonb_build_object(
    'active', today >= season.starts_on and today < season.ends_on,
    'day', least(15, greatest(0, today - season.starts_on + 1)),
    'startsAt', season.starts_on::timestamp at time zone 'Europe/Paris',
    'endsAt', season.ends_on::timestamp at time zone 'Europe/Paris',
    'balance', (select karas_balance from public.user_profiles where user_id = player),
    'packPrice', 750,
    'goal', season.tree_goal,
    'total', season.tree_total,
    'contributed', (select coalesce(sum(amount), 0) from public.christmas_tree_contributions where user_id = player),
    'treeRewardClaimed', exists(select 1 from public.christmas_packs where user_id = player and kind = 'tree'),
    'gifts', (select jsonb_agg(jsonb_build_object(
      'day', d, 'karas', public.christmas_gift_amount(d),
      'claimed', exists(select 1 from public.christmas_advent_claims c where c.user_id = player and c.day = d)
    ) order by d) from generate_series(1, 15) d),
    'packs', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind)
      order by granted_at, id), '[]'::jsonb)
      from public.christmas_packs where user_id = player and opened_cards is null)
  );
end;
$$;

create function public.christmas_player() returns uuid
language plpgsql security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('christmas:' || player::text, 0));
  perform public.assert_player_not_banned();
  if exists(select 1 from public.account_deletion_log where user_id = player) then
    raise exception 'ACCOUNT_DELETED';
  end if;
  return player;
end;
$$;

create function public.christmas_event_action(p_action text, p_value integer, p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  today date := (clock_timestamp() at time zone 'Europe/Paris')::date;
  season public.christmas_event%rowtype;
  donation integer;
begin
  if p_request is null then raise exception 'CHRISTMAS_INVALID_REQUEST'; end if;
  select * into season from public.christmas_event where singleton;
  if not found or today < season.starts_on or today >= season.ends_on then
    raise exception 'CHRISTMAS_CLOSED';
  end if;

  case p_action
  when 'gift' then
    if p_value is null or p_value not between 1 and 15 or p_value > today - season.starts_on + 1 then
      raise exception 'CHRISTMAS_GIFT_LOCKED';
    end if;
    insert into public.christmas_advent_claims(user_id, day) values(player, p_value) on conflict do nothing;
    if found then
      if p_value = 15 then
        insert into public.christmas_packs(user_id, kind, request_id) values(player, 'advent', p_request);
      else
        perform public.credit_karas(player, public.christmas_gift_amount(p_value));
      end if;
    end if;
  when 'donate' then
    if p_value is null or p_value <= 0 then raise exception 'CHRISTMAS_INVALID_AMOUNT'; end if;
    if exists(select 1 from public.christmas_tree_contributions where user_id = player and request_id = p_request) then
      return public.get_christmas_event();
    end if;
    select * into season from public.christmas_event where singleton for update;
    donation := least(p_value, season.tree_goal - season.tree_total);
    if donation <= 0 then raise exception 'CHRISTMAS_TREE_FULL'; end if;
    perform public.debit_karas(player, donation);
    insert into public.christmas_tree_contributions(user_id, request_id, amount)
      values(player, p_request, donation);
    update public.christmas_event set tree_total = tree_total + donation where singleton;
  when 'tree' then
    if season.tree_total < season.tree_goal then raise exception 'CHRISTMAS_TREE_LOCKED'; end if;
    insert into public.christmas_packs(user_id, kind, request_id)
      values(player, 'tree', p_request) on conflict do nothing;
  when 'buy' then
    insert into public.christmas_packs(user_id, kind, request_id)
      values(player, 'christmas', p_request) on conflict do nothing;
    if found then perform public.debit_karas(player, 750); end if;
  else
    raise exception 'CHRISTMAS_INVALID_REQUEST';
  end case;
  return public.get_christmas_event();
end;
$$;

create function public.open_christmas_booster(p_pack uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  pack public.christmas_packs%rowtype;
  chosen_lr uuid;
  picked public.cards%rowtype;
  copy uuid;
  stamp timestamptz := clock_timestamp();
  result jsonb := '[]'::jsonb;
begin
  select * into pack from public.christmas_packs where id = p_pack and user_id = player for update;
  if not found then raise exception 'CHRISTMAS_PACK_NOT_FOUND'; end if;
  if pack.opened_cards is not null then return pack.opened_cards; end if;

  if pack.kind = 'tree' then
    -- Give each of the three editions an equal chance, then draw within it.
    with pool as (
      select id, case when starts_with(source_id, 'gta-sunset-') then 'sunset'
        when starts_with(source_id, 'blackout-') then 'blackout' else 'christmas' end as edition
      from public.cards where source = 'manual' and event_only and rarete_base = 'LR'
        and (starts_with(source_id, 'gta-sunset-') or starts_with(source_id, 'blackout-') or starts_with(source_id, 'christmas-'))
    ), selected_edition as (
      select edition from pool group by edition having (select count(distinct edition) from pool) = 3
      order by random() limit 1
    )
    select id into chosen_lr from pool join selected_edition using(edition) order by random() limit 1;
  elsif pack.kind = 'advent' then
    select id into chosen_lr from public.cards
      where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'LR'
      order by random() limit 1;
  end if;
  if pack.kind <> 'christmas' and chosen_lr is null then raise exception 'CHRISTMAS_ROSTER_INCOMPLETE'; end if;

  for picked in
    with candidates as (
      -- Five cards in each rarity give the first non-guaranteed slot 95% SSR and 5% LR.
      select c.id, -ln(greatest(random(), 0.000000001))
        / case c.rarete_base when 'LR' then 1.0 else 19.0 end as draw_rank
      from public.cards c where c.source = 'manual' and c.event_only and starts_with(c.source_id, 'christmas-')
        and c.rarete_base in ('SSR', 'LR')
        and c.id is distinct from chosen_lr
      order by draw_rank limit case when chosen_lr is null then 3 else 2 end
    ), picked_ids as (
      select id, draw_rank from candidates
      union all select chosen_lr, null where chosen_lr is not null
    )
    select c.* from picked_ids join public.cards c using(id) order by picked_ids.draw_rank nulls last
  loop
    insert into public.user_cards(user_id, card_id, date_obtention, rarity)
      values(player, picked.id, stamp, picked.rarete_base) returning id into copy;
    result := result || jsonb_build_array(jsonb_build_object(
      'id', picked.id, 'name', picked.nom, 'category', picked.categorie, 'anime', picked.franchise,
      'liveFranchise', true, 'rarity', picked.rarete_base, 'image', picked.image_url,
      'catalogueImage', picked.image_url, 'instanceId', copy, 'obtainedAt', stamp,
      'shiny', false, 'isEvolved', false, 'eventOnly', true
    ));
  end loop;
  if jsonb_array_length(result) <> 3 then raise exception 'CHRISTMAS_ROSTER_INCOMPLETE'; end if;
  update public.christmas_packs set opened_cards = result where id = pack.id;
  return result;
end;
$$;

revoke all on function public.christmas_gift_amount(integer), public.christmas_player(),
  public.get_christmas_event(), public.christmas_event_action(text, integer, uuid),
  public.open_christmas_booster(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_christmas_event(), public.christmas_event_action(text, integer, uuid),
  public.open_christmas_booster(uuid) to authenticated;
notify pgrst, 'reload schema';

commit;

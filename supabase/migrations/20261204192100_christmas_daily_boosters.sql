begin;

-- A Christmas day runs from 20:00 to 20:00 in the event's time zone.
create function public.christmas_day(p_at timestamptz) returns date
language sql stable set search_path = '' as $$
  select ((p_at at time zone 'Europe/Paris') - interval '20 hours')::date;
$$;

create function public.christmas_reset_at(p_day date) returns timestamptz
language sql stable set search_path = '' as $$
  select (p_day + time '20:00') at time zone 'Europe/Paris';
$$;

create function public.christmas_pack_lr_rate(p_free_count integer) returns double precision
language sql immutable set search_path = '' as $$
  select 1 - power(0.8::double precision, 1.0 / (15 * (3 + p_free_count)));
$$;

alter table public.christmas_event drop constraint christmas_event_check;
update public.christmas_event set ends_on = starts_on + 15 where ends_on <> starts_on + 15;
alter table public.christmas_event add constraint christmas_event_duration_check check (ends_on = starts_on + 15);

alter table public.christmas_packs
  add column free_day date,
  add column free_slot smallint,
  add column lr_rate double precision,
  add constraint christmas_packs_free_day_slot_check check (
    (free_day is null and free_slot is null)
    or (kind = 'christmas' and free_day is not null and free_slot is not null
      and free_slot between 1 and 2 and lr_rate is not null)
  ),
  add constraint christmas_packs_lr_rate_check check (
    lr_rate is null or (kind = 'christmas' and lr_rate > 0 and lr_rate < 1)
  ),
  add unique (user_id, free_day, free_slot);

create index christmas_paid_packs_by_day on public.christmas_packs(user_id, granted_at)
where kind = 'christmas' and free_day is null;

create function public.christmas_purchased_on(p_player uuid, p_day date) returns integer
language sql stable set search_path = '' as $$
  select count(*)::integer from public.christmas_packs
  where user_id = p_player and kind = 'christmas' and free_day is null
    and granted_at >= public.christmas_reset_at(p_day)
    and granted_at < public.christmas_reset_at(p_day + 1);
$$;

-- Caller holds the Christmas player lock. Unopened credits remain in the
-- reserve. A day's rate is set when its free packs are first credited, and
-- all purchases for that day use that rate even if membership changes.
create function public.credit_christmas_free_packs(p_player uuid, p_start date, p_day date)
returns double precision language plpgsql set search_path = '' as $$
declare
  rate double precision;
  free_count integer;
  first_day date;
begin
  select lr_rate into rate from public.christmas_packs
  where user_id = p_player and free_day = p_day and free_slot = 1;
  if found then return rate; end if;

  free_count := case when public.billing_has_game_pro(p_player) then 2 else 1 end;
  rate := public.christmas_pack_lr_rate(free_count);
  select greatest(p_start, public.christmas_day((to_jsonb(u)->>'created_at')::timestamptz))
    into strict first_day from auth.users u where u.id = p_player;
  insert into public.christmas_packs(user_id, kind, request_id, granted_at, free_day, free_slot, lr_rate)
    select p_player, 'christmas', gen_random_uuid(), public.christmas_reset_at(d.day), d.day, slot.number, rate
    from generate_series(0, p_day - first_day) as offset_from_start(days)
    cross join lateral (select first_day + offset_from_start.days as day) d
    cross join generate_series(1, free_count) as slot(number)
    where not exists (
      select 1 from public.christmas_packs p
      where p.user_id = p_player and p.free_day = d.day and p.free_slot = 1
    )
    on conflict (user_id, free_day, free_slot) do nothing;
  return rate;
end;
$$;

revoke all on function public.christmas_day(timestamptz), public.christmas_reset_at(date),
  public.christmas_pack_lr_rate(integer), public.christmas_purchased_on(uuid,date),
  public.credit_christmas_free_packs(uuid,date,date)
  from public, anon, authenticated, service_role;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_christmas_event()',
      $old$ STABLE SECURITY DEFINER$old$,
      $new$ VOLATILE SECURITY DEFINER$new$
    ),
    (
      'public.get_christmas_event()',
      $old$  today date := (statement_timestamp() at time zone 'Europe/Paris')::date;$old$,
      $new$  today date;
  rate double precision;
  active boolean;
  free_count integer;$new$
    ),
    (
      'public.get_christmas_event()',
      $old$  if not found then return null; end if;
  return jsonb_build_object($old$,
      $new$  if not found then return null; end if;
  today := public.christmas_day(clock_timestamp());
  active := today >= season.starts_on and today < season.ends_on;
  if active then
    select lr_rate into rate from public.christmas_packs
    where user_id = player and free_day = today and free_slot = 1;
    if not found then
      perform public.christmas_player();
      today := public.christmas_day(clock_timestamp());
      active := today >= season.starts_on and today < season.ends_on;
      if active then
        rate := public.credit_christmas_free_packs(player, season.starts_on, today);
      end if;
    end if;
    select count(*)::integer into free_count from public.christmas_packs
    where user_id = player and free_day = today;
  end if;
  return jsonb_build_object($new$
    ),
    (
      'public.get_christmas_event()',
      $old$'active', today >= season.starts_on and today < season.ends_on,$old$,
      $new$'active', active,$new$
    ),
    (
      'public.get_christmas_event()',
      $old$    'packPurchaseLimit', 10,$old$,
      $new$    'packPurchaseLimit', case when active then greatest(0, 3 - public.christmas_purchased_on(player, today)) else 0 end,
    'freePacksToday', free_count,
    'lrRatePerPack', rate,
    'nextResetAt', case
      when today < season.starts_on then public.christmas_reset_at(season.starts_on)
      when today + 1 < season.ends_on then public.christmas_reset_at(today + 1)
    end,$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$  today date := (clock_timestamp() at time zone 'Europe/Paris')::date;$old$,
      $new$  stamp timestamptz := clock_timestamp();
  today date := public.christmas_day(stamp);
  quantity integer;
  rate double precision;$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$  if p_request is null then raise exception 'CHRISTMAS_INVALID_REQUEST'; end if;
  select * into season$old$,
      $new$  if p_request is null then raise exception 'CHRISTMAS_INVALID_REQUEST'; end if;
  -- A completed purchase can be retried after a reset without using the new quota.
  if p_action = 'buy' and exists (
    select 1 from public.christmas_packs
    where user_id = player and kind = 'christmas' and request_id = p_request
      and purchase_slot = 1 and free_day is null
  ) then
    return public.get_christmas_event();
  end if;
  select * into season$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$    -- Legacy clients send zero for a single pack. The player lock serializes retries.
    if p_value is null or p_value not between 0 and 10 then
      raise exception 'CHRISTMAS_INVALID_AMOUNT';
    end if;
    if not exists (
      select 1 from public.christmas_packs
      where user_id = player and kind = 'christmas' and request_id = p_request and purchase_slot = 1
    ) then
      perform public.debit_karas(player, 750 * greatest(1, p_value));
      insert into public.christmas_packs(user_id, kind, request_id, purchase_slot)
        select player, 'christmas', p_request, slot
        from generate_series(1, greatest(1, p_value)) as slots(slot);
    end if;$old$,
      $new$    if p_value is null or p_value not between 0 and 3 then
      raise exception 'CHRISTMAS_INVALID_AMOUNT';
    end if;
    quantity := greatest(1, p_value);
    if public.christmas_purchased_on(player, today) + quantity > 3 then
      raise exception 'CHRISTMAS_DAILY_LIMIT';
    end if;
    rate := public.credit_christmas_free_packs(player, season.starts_on, today);
    perform public.debit_karas(player, 750 * quantity);
    insert into public.christmas_packs(user_id, kind, request_id, granted_at, purchase_slot, lr_rate)
      select player, 'christmas', p_request, stamp, slot, rate
      from generate_series(1, quantity) as slots(slot);$new$
    ),
    (
      'public.open_christmas_booster(uuid)',
      $old$  if pack.kind = 'tree' then$old$,
      $new$  if pack.kind = 'christmas' then
    if random() < coalesce(pack.lr_rate, public.christmas_pack_lr_rate(1)) then
      select id into guaranteed_card from public.cards
      where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'LR'
      order by random() limit 1;
      if not found then raise exception 'CHRISTMAS_ROSTER_INCOMPLETE'; end if;
    end if;
  elsif pack.kind = 'tree' then$new$
    ),
    (
      'public.open_christmas_booster(uuid)',
      $old$      -- Normalize by the eligible count to keep 95% SSR and 5% LR for the first random slot.
      select c.id, -ln(greatest(random(), 0.000000001))
        * count(*) over (partition by c.rarete_base)
        / case c.rarete_base when 'LR' then 1.0 else 19.0 end as draw_rank
      from public.cards c where c.source = 'manual' and c.event_only and starts_with(c.source_id, 'christmas-')
        and c.rarete_base in ('SSR', 'LR')$old$,
      $new$      select c.id, case when pack.kind = 'christmas' then random()
        else -ln(greatest(random(), 0.000000001))
          * count(*) over (partition by c.rarete_base)
          / case c.rarete_base when 'LR' then 1.0 else 19.0 end
        end as draw_rank
      from public.cards c
      where (
        (pack.kind = 'christmas' and not c.event_only and c.rarete_base in ('C', 'R', 'SR'))
        or (pack.kind <> 'christmas' and c.source = 'manual' and c.event_only
          and starts_with(c.source_id, 'christmas-') and c.rarete_base in ('SSR', 'LR'))
      )$new$
    ),
    (
      'public.open_christmas_booster(uuid)',
      $old$'eventOnly', true$old$,
      $new$'eventOnly', picked.event_only$new$
    )
  ) as patches(signature, old_sql, new_sql)
  loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas schedule or draw patch missing in % (%)', patch.signature, patch.old_sql;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end $patch$;

-- The Advent, tree, catalogue publication and seasonal shop share the same
-- opening and closing times as the booster schedule.
do $patch$
declare
  signature text;
  definition text;
  updated text;
  timing record;
begin
  foreach signature in array array[
    'public.get_christmas_event()',
    'public.christmas_event_action(text,integer,uuid)',
    'public.finalize_christmas_tree()',
    'public.get_christmas_tree_chat()',
    'public.send_christmas_tree_message(text,uuid,text)',
    'public.sync_christmas_tree_rewards(integer)',
    'public.get_card_cosmetic_shop()',
    'public.buy_card_cosmetic(text,integer,integer,uuid)',
    'public.publish_christmas_cards()'
  ] loop
    definition := pg_get_functiondef(signature::regprocedure);
    updated := definition;
    for timing in select * from (values
      ($old$(statement_timestamp() at time zone 'Europe/Paris')::date$old$, 'public.christmas_day(statement_timestamp())'),
      ($old$(clock_timestamp() at time zone 'Europe/Paris')::date$old$, 'public.christmas_day(clock_timestamp())'),
      ($old$(sent_at at time zone 'Europe/Paris')::date$old$, 'public.christmas_day(sent_at)'),
      ($old$season.starts_on::timestamp at time zone 'Europe/Paris'$old$, 'public.christmas_reset_at(season.starts_on)'),
      ($old$season.ends_on::timestamp at time zone 'Europe/Paris'$old$, 'public.christmas_reset_at(season.ends_on)')
    ) as replacements(previous, replacement) loop
      updated := replace(updated, timing.previous, timing.replacement);
    end loop;
    if updated = definition then raise exception 'Christmas reset patch missing in %', signature; end if;
    execute updated;
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

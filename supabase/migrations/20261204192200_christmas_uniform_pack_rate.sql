begin;

-- Keep the standard target of 20% for 60 boosters. Every Christmas booster
-- uses the same rate, including packs already in the reserve.
create function public.christmas_pack_lr_rate() returns double precision
language sql immutable set search_path = '' as $$
  select 1 - power(0.8::double precision, 1.0 / 60);
$$;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_christmas_event()',
      $old$    select lr_rate into rate from public.christmas_packs
    where user_id = player and free_day = today and free_slot = 1;
    if not found then$old$,
      $new$    if not exists (
      select 1 from public.christmas_packs
      where user_id = player and free_day = today and free_slot = 1
    ) then$new$
    ),
    (
      'public.get_christmas_event()',
      $old$        rate := public.credit_christmas_free_packs(player, season.starts_on, today);$old$,
      $new$        perform public.credit_christmas_free_packs(player, season.starts_on, today);$new$
    ),
    (
      'public.get_christmas_event()',
      $old$    'lrRatePerPack', rate,$old$,
      $new$    'lrRatePerPack', case when active then public.christmas_pack_lr_rate() end,$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$    rate := public.credit_christmas_free_packs(player, season.starts_on, today);
    perform public.debit_karas(player, 750 * quantity);
    insert into public.christmas_packs(user_id, kind, request_id, granted_at, purchase_slot, lr_rate)
      select player, 'christmas', p_request, stamp, slot, rate$old$,
      $new$    perform public.debit_karas(player, 750 * quantity);
    insert into public.christmas_packs(user_id, kind, request_id, granted_at, purchase_slot)
      select player, 'christmas', p_request, stamp, slot$new$
    ),
    (
      'public.open_christmas_booster(uuid)',
      $old$coalesce(pack.lr_rate, public.christmas_pack_lr_rate(1))$old$,
      $new$public.christmas_pack_lr_rate()$new$
    ),
    (
      'public.get_christmas_event()',
      $old$  rate double precision;
$old$,
      ''
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$  rate double precision;
$old$,
      ''
    )
  ) as patches(signature, previous, replacement)
  loop
    definition := replace(pg_get_functiondef(patch.signature::regprocedure), chr(13), '');
    if strpos(definition, patch.previous) = 0 then
      raise exception 'Christmas shared rate patch missing in % (%)', patch.signature, patch.previous;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

drop function public.credit_christmas_free_packs(uuid,date,date);
drop function public.christmas_pack_lr_rate(integer);

alter table public.christmas_packs
  drop constraint christmas_packs_free_day_slot_check,
  drop column lr_rate,
  add constraint christmas_packs_free_day_slot_check check (
    (free_day is null and free_slot is null)
    or (kind = 'christmas' and free_day is not null and free_slot is not null and free_slot between 1 and 2)
  );

-- Caller holds the Christmas player lock. Free packs are credited once per day.
create function public.credit_christmas_free_packs(p_player uuid, p_start date, p_day date)
returns void language plpgsql set search_path = '' as $$
declare
  free_count integer;
  first_day date;
begin
  free_count := case when public.billing_has_game_pro(p_player) then 2 else 1 end;
  select greatest(p_start, public.christmas_day((to_jsonb(u)->>'created_at')::timestamptz))
    into strict first_day from auth.users u where u.id = p_player;
  insert into public.christmas_packs(user_id, kind, request_id, granted_at, free_day, free_slot)
    select p_player, 'christmas', gen_random_uuid(), public.christmas_reset_at(d.day), d.day, slot.number
    from generate_series(0, p_day - first_day) as offset_from_start(days)
    cross join lateral (select first_day + offset_from_start.days as day) d
    cross join generate_series(1, free_count) as slot(number)
    where not exists (
      select 1 from public.christmas_packs p
      where p.user_id = p_player and p.free_day = d.day and p.free_slot = 1
    )
    on conflict (user_id, free_day, free_slot) do nothing;
end;
$$;

revoke all on function public.christmas_pack_lr_rate(), public.credit_christmas_free_packs(uuid,date,date)
  from public, anon, authenticated, service_role;

notify pgrst, 'reload schema';
commit;

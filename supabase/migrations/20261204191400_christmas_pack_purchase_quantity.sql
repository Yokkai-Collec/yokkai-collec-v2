begin;

alter table public.christmas_packs
  add column purchase_slot smallint not null default 1,
  add constraint christmas_packs_purchase_slot_check
    check (purchase_slot = 1 or (kind = 'christmas' and purchase_slot between 2 and 10)),
  drop constraint christmas_packs_user_id_kind_request_id_key,
  add unique (user_id, kind, request_id, purchase_slot);

do $patch$
declare
  definition text;
  previous text := $before$  when 'buy' then
    insert into public.christmas_packs(user_id, kind, request_id)
      values(player, 'christmas', p_request) on conflict do nothing;
    if found then perform public.debit_karas(player, 750); end if;$before$;
  replacement text := $after$  when 'buy' then
    -- Legacy clients send zero for a single pack. The player lock serializes retries.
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
    end if;$after$;
begin
  definition := replace(pg_get_functiondef('public.christmas_event_action(text,integer,uuid)'::regprocedure), chr(13), '');
  if strpos(definition, previous) = 0 then raise exception 'Christmas purchase patch missing'; end if;
  execute replace(definition, previous, replacement);

  definition := pg_get_functiondef('public.get_christmas_event()'::regprocedure);
  if strpos(definition, $before$    'packPrice', 750,$before$) = 0 then
    raise exception 'Christmas shop status patch missing';
  end if;
  execute replace(definition, $before$    'packPrice', 750,$before$, $after$    'packPrice', 750,
    'packPurchaseLimit', 10,$after$);
end $patch$;

notify pgrst, 'reload schema';
commit;

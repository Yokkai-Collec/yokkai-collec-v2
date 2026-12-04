begin;

create function public.christmas_booster_price() returns integer
language sql immutable set search_path = '' as $$
  select 100;
$$;

revoke all on function public.christmas_booster_price()
  from public, anon, authenticated, service_role;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_christmas_event()',
      $old$'packPrice', 750,$old$,
      $new$'packPrice', public.christmas_booster_price(),$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$perform public.debit_karas(player, 750 * quantity);$old$,
      $new$perform public.debit_karas(player, public.christmas_booster_price() * quantity);$new$
    )
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, patch.previous) = 0 then
      raise exception 'Christmas booster price patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

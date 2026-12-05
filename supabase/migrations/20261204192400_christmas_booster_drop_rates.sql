begin;

-- Boosters can still be opened after the event. Keep reporting the draw rate.
do $patch$
declare
  definition text := pg_get_functiondef('public.get_christmas_event()'::regprocedure);
  previous constant text := 'case when active then public.christmas_pack_lr_rate() end';
begin
  if strpos(definition, previous) = 0 then
    raise exception 'Christmas booster drop rate missing in get_christmas_event';
  end if;
  execute replace(definition, previous, 'public.christmas_pack_lr_rate()');
end $patch$;

notify pgrst, 'reload schema';
commit;

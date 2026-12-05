begin;

do $$
declare
  definition text := pg_get_functiondef('public.open_christmas_booster(uuid)'::regprocedure);
  draw_condition text := 'when pack.kind = ''christmas'' then random()';
  classic_condition text := 'pack.kind = ''christmas'' and not c.event_only';
  event_condition text := 'pack.kind <> ''christmas'' and c.source = ''manual''';
begin
  if array_length(string_to_array(definition, draw_condition), 1) <> 2
    or array_length(string_to_array(definition, classic_condition), 1) <> 2
    or array_length(string_to_array(definition, event_condition), 1) <> 2 then
    raise exception 'Christmas booster candidate draw has changed';
  end if;

  -- The tree keeps its guaranteed event LR and shares the purchased
  -- booster’s uniform draw from classic C, R and SR cards.
  definition := replace(definition, draw_condition, 'when pack.kind in (''christmas'', ''tree'') then random()');
  definition := replace(definition, classic_condition, 'pack.kind in (''christmas'', ''tree'') and not c.event_only');
  definition := replace(definition, event_condition, 'pack.kind not in (''christmas'', ''tree'') and c.source = ''manual''');
  execute definition;
end;
$$;

commit;

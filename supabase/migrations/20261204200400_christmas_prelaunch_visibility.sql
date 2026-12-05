begin;
set local lock_timeout = '5s';

do $$
declare
  patch record;
  definition text;
  marker text := '  select * into season from public.christmas_event where singleton;';
begin
  for patch in select * from (values
    ('public.get_christmas_event()', 'return null'),
    ('public.get_christmas_tree()', 'return null'),
    ('public.get_christmas_tree_chat()', 'raise exception ''CHRISTMAS_CLOSED''')
  ) as patches(signature, closed_action)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, marker) = 0 then
      raise exception 'Christmas schedule lookup missing in %', patch.signature;
    end if;
    execute replace(definition, marker, marker || format(E'\n  if public.christmas_day(statement_timestamp()) < season.starts_on then %s; end if;', patch.closed_action));
  end loop;
end;
$$;

commit;

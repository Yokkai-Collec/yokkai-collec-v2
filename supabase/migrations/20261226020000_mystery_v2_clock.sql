begin;
set local lock_timeout = '5s';

-- Keep the sample outside mysteryV2: reading the same result twice must
-- produce the same draw. Clocks for pending claims also work across editions.
do $patch$
declare
  definition text;
  patch record;
begin
  for patch in select * from (values
    ('public.mystery_v2_payload(uuid)'::regprocedure,
     'return jsonb_build_object(''mysteryLrChance'',',
     'return jsonb_build_object(''serverNow'',clock_timestamp(),''mysteryLrChance'','),
    ('public.mystery_v2_payload(uuid)'::regprocedure,
     '''nextShiny'',public.mystery_v2_rates(',
     '''shinyMisses'',r.misses,''nextShinyMisses'',next_streak,
      ''nextShiny'',public.mystery_v2_rates('),
    ('public.my_pending_mystery_choices()'::regprocedure,
     '''deadline'',r.deadline,',
     '''deadline'',r.deadline,''serverNow'',statement_timestamp(),')
  ) as patches(signature,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.signature);
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_CLOCK_PATCH_MISSING %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $patch$;
commit;

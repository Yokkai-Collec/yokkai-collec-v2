begin;
set local lock_timeout = '5s';

-- Preserve the published row's UUID and all collection/binder references.
update public.cards
set source_id = 'christmas-hisoka', nom = 'Hisoka (Christmas)',
    franchise = 'Hunter x Hunter', image_url = '/assets/events/christmas/cards/hisoka.jpg'
where source = 'manual' and source_id = 'christmas-erza-scarlet' and event_only;

-- Patch only the roster entry, preserving the deployed schedule and guards.
do $patch$
declare
  definition text := pg_get_functiondef('public.publish_christmas_cards()'::regprocedure);
  previous text := $old$('manual', 'christmas-erza-scarlet', 'Erza Scarlet (Christmas)', 'ANIME/MANGA', 'Fairy Tail', 'LR', '/assets/events/christmas/cards/erza-scarlet.webp', true)$old$;
  replacement text := $new$('manual', 'christmas-hisoka', 'Hisoka (Christmas)', 'ANIME/MANGA', 'Hunter x Hunter', 'LR', '/assets/events/christmas/cards/hisoka.jpg', true)$new$;
begin
  if strpos(definition, previous) = 0 then
    raise exception 'Christmas Erza roster entry missing';
  end if;
  execute replace(definition, previous, replacement);
end;
$patch$;

select public.publish_christmas_cards();
update public.catalogue_links_cache_state set version = version + 1 where singleton;
notify pgrst, 'reload schema';
commit;

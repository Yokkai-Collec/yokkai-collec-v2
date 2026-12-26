begin;

-- Keep the existing Pro checks and legacy IDs. Only the list of allowed
-- avatar frames changes. Fail explicitly if a newer guard has replaced it.
do $migration$
declare
  definition text := pg_get_functiondef('public.guard_pro_profile_style()'::regprocedure);
  previous constant text := $old$('none','orbit','crystal','bloom','flame','cat','royal','sakura','wings','electric','laurel','fox','roses','lunar','dragon','ocean','pixel','bloodmoon','shadow','rage')$old$;
  additions constant text := $new$,'koi','phoenix','tempest','aurora','wisteria','spirits','clockwork','lava','enchanted','serpent','comets','frost','inferno','angel','snowfall','darkmoon','nether','ink','scarlet','noir')$new$;
begin
  if (length(definition) - length(replace(definition, previous, ''))) <> length(previous) then
    raise exception 'AVATAR_FRAME_CATALOG_CHANGED';
  end if;
  execute replace(definition, previous, left(previous, -1) || additions);
end;
$migration$;

notify pgrst, 'reload schema';
commit;

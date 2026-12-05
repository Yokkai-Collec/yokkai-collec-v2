-- Run with psql against local Supabase after christmas_preview.sql.
-- Pass the UUID of the local test account with -v player_id=<uuid>.
begin;

select set_config('yokkai.christmas_preview_player', :'player_id'::uuid::text, true);

create schema if not exists christmas_preview;

create table if not exists christmas_preview.guaranteed_packs (
  pack_id uuid primary key references public.christmas_packs(id) on delete cascade
);

do $recipe$
declare
  player constant uuid := current_setting('yokkai.christmas_preview_player')::uuid;
  draw_condition constant text := 'random() < public.christmas_pack_lr_rate() then';
  definition text;
  starts_on date;
  test_pack uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('christmas:' || player::text, 0));
  if not exists (select from public.user_profiles where user_id = player) then
    raise exception 'Local test profile not found';
  end if;

  select season.starts_on into strict starts_on from public.christmas_event season where singleton;
  select pg_get_functiondef('public.open_christmas_booster(uuid)'::regprocedure) into definition;
  if strpos(definition, 'christmas_preview.guaranteed_packs') = 0 then
    if strpos(definition, draw_condition) = 0 then
      raise exception 'Expected the uniform Christmas booster rate in the local database';
    end if;
    execute replace(definition, draw_condition,
      'exists (select 1 from christmas_preview.guaranteed_packs where pack_id = pack.id) or ' || draw_condition);
  end if;

  select pack.id into test_pack
  from christmas_preview.guaranteed_packs fixture
  join public.christmas_packs pack on pack.id = fixture.pack_id
  where pack.user_id = player and pack.opened_cards is null;

  if test_pack is null then
    insert into public.christmas_packs(user_id, kind, request_id, granted_at)
    select player, 'christmas', gen_random_uuid(),
      least(public.christmas_reset_at(starts_on), min(granted_at)) - interval '1 second'
    from public.christmas_packs
    where user_id = player and opened_cards is null
    returning id into test_pack;

    insert into christmas_preview.guaranteed_packs(pack_id) values (test_pack);
  end if;

  raise notice 'Guaranteed Christmas booster ready: %', test_pack;
end
$recipe$;

commit;

begin;
set local lock_timeout = '3s';

create or replace view public.catalogue_event_binder_links with (security_invoker = true) as
select c.id as card_id, c.categorie as category, 'Blackout'::text as source_license,
  'series:0dd0e236-2f4d-4410-9e4b-c2f814910724'::text as binder_key,
  'Blackout'::text as display_name, 'series'::text as origin,
  '0dd0e236-2f4d-4410-9e4b-c2f814910724'::uuid as series_binder_id,
  true as counts_for_completion
from public.cards c
where c.event_only and c.source = 'manual' and c.source_id like 'blackout-%'
  and c.rarete_base = 'LR'
union all
select c.id, c.categorie, 'Christmas',
  'series:420dab20-530c-40cd-9829-1c3314e87469', 'Christmas', 'series',
  '420dab20-530c-40cd-9829-1c3314e87469'::uuid, true
from public.cards c
where c.event_only and c.source = 'manual' and starts_with(c.source_id, 'christmas-')
  and c.rarete_base = 'LR';

create function public.publish_christmas_cards()
returns void language plpgsql set search_path = '' as $publish$
begin
  if not exists (
    select 1 from public.christmas_event e
    where e.singleton and e.starts_on <= (statement_timestamp() at time zone 'Europe/Paris')::date
  ) then
    return;
  end if;

  if (select count(*) from public.catalogue_event_binder_links where display_name = 'Christmas') = 10 then
    return;
  end if;

  insert into public.cards
    (source, source_id, nom, categorie, franchise, rarete_base, image_url, event_only)
  values
    ('manual', 'christmas-asta', 'Asta (Christmas)', 'ANIME/MANGA', 'Black Clover', 'LR', '/assets/events/christmas/cards/asta.webp', true),
    ('manual', 'christmas-karina', 'Karina (Christmas)', 'ARTIST', 'KPOP', 'LR', '/assets/events/christmas/cards/karina.webp', true),
    ('manual', 'christmas-jon-snow', 'Jon Snow (Christmas)', 'SERIE', 'Game of Thrones', 'LR', '/assets/events/christmas/cards/jon-snow.webp', true),
    ('manual', 'christmas-shoto-todoroki', 'Shoto Todoroki (Christmas)', 'ANIME/MANGA', 'My Hero Academia', 'LR', '/assets/events/christmas/cards/shoto-todoroki.webp', true),
    ('manual', 'christmas-shawn-frost', 'Shawn Frost (Christmas)', 'VIDEO GAMES', 'Inazuma Eleven', 'LR', '/assets/events/christmas/cards/shawn-frost.webp', true),
    ('manual', 'christmas-erza-scarlet', 'Erza Scarlet (Christmas)', 'ANIME/MANGA', 'Fairy Tail', 'LR', '/assets/events/christmas/cards/erza-scarlet.webp', true),
    ('manual', 'christmas-batman', 'Batman (Christmas)', 'COMICS', 'DC Comics', 'LR', '/assets/events/christmas/cards/batman.webp', true),
    ('manual', 'christmas-shanks', 'Shanks (Christmas)', 'ANIME/MANGA', 'One Piece', 'LR', '/assets/events/christmas/cards/shanks.webp', true),
    ('manual', 'christmas-nezuko', 'Nezuko Kamado (Christmas)', 'ANIME/MANGA', 'Demon Slayer: Kimetsu no Yaiba', 'LR', '/assets/events/christmas/cards/nezuko.webp', true),
    ('manual', 'christmas-makima', 'Makima (Christmas)', 'ANIME/MANGA', 'Chainsaw Man', 'LR', '/assets/events/christmas/cards/makima.webp', true)
  on conflict (source, source_id) do nothing;

  if (select count(*) from public.catalogue_event_binder_links where display_name = 'Christmas') <> 10 then
    raise exception 'CHRISTMAS_ROSTER_INCOMPLETE';
  end if;
end
$publish$;
revoke all on function public.publish_christmas_cards() from public, anon, authenticated, service_role;

select cron.schedule('publish-christmas-cards', '* * * * *', 'select public.publish_christmas_cards()');
select public.publish_christmas_cards();

update public.catalogue_links_cache_state set version = version + 1 where singleton;
notify pgrst, 'reload schema';
commit;

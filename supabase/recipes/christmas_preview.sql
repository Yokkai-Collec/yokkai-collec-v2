-- Enable the season in a local Supabase instance. Keep the final advent door open for the preview.
begin;

insert into public.christmas_event(starts_on, ends_on)
values ((now() at time zone 'Europe/Paris')::date - 14,
  (now() at time zone 'Europe/Paris')::date + 7)
on conflict (singleton) do nothing;

with roster(edition_id, base_source, base_id, rarity) as (values
  ('christmas-toshiro-hitsugaya', 'anilist', '245', 'LR'),
  ('christmas-ariana-grande', 'manual', 'manual-1019e12b6e59b341c6cf82c8', 'LR'),
  ('christmas-jon-snow', 'manual', 'manual-0d402a86a7a8037f976eabc5', 'LR'),
  ('christmas-emilia', 'anilist', '88572', 'LR'),
  ('christmas-shawn-frost', 'manual', 'manual-3a50c0f75d0f4f0b79bf5d11', 'LR'),
  ('christmas-tony-tony-chopper', 'anilist', '309', 'SSR'),
  ('christmas-stray-kids', 'manual', 'manual-90fc28c61b151f88503438a1', 'SSR'),
  ('christmas-ice-king', 'manual', 'manual-3d396dc63f5b4be52d5ee750', 'SSR'),
  ('christmas-rudolph-holiday', 'manual', 'manual-662a125920436f08406d3b2c', 'SSR'),
  ('christmas-winter', 'manual', 'manual-d08c6baf6cc9e69e3eed7e4d', 'SSR')
)
insert into public.cards(source, source_id, nom, categorie, franchise, rarete_base, image_url, event_only)
select 'manual', r.edition_id, initcap(base.nom) || ' (Christmas)', base.categorie, base.franchise, r.rarity::public.card_rarity,
  '/assets/events/christmas/cards/' || substr(r.edition_id, length('christmas-') + 1) || '.webp', true
from roster r join public.cards base on (base.source, base.source_id) = (r.base_source, r.base_id)
where not base.event_only
on conflict (source, source_id) do update set
  nom = excluded.nom, categorie = excluded.categorie, franchise = excluded.franchise,
  rarete_base = excluded.rarete_base, image_url = excluded.image_url, event_only = true;

do $seed$
begin
  if not (select count(*) = 10 and count(*) filter(where rarete_base = 'LR') = 5
    and count(*) filter(where rarete_base = 'SSR') = 5
    from public.cards where source = 'manual' and starts_with(source_id, 'christmas-') and event_only) then
    raise exception 'CHRISTMAS_ROSTER_INCOMPLETE';
  end if;
end $seed$;

insert into public.card_cosmetic_offers(id, kind, price, for_sale)
values ('christmas_star', 'back', 2500, true)
on conflict (id) do update set price = excluded.price, for_sale = excluded.for_sale;

notify pgrst, 'reload schema';
commit;

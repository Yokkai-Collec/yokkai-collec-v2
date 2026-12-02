-- Enable the season in a local Supabase instance. Keep the final advent door open for the preview.
begin;

insert into public.christmas_event(starts_on, ends_on)
values ((now() at time zone 'Europe/Paris')::date - 14,
  (now() at time zone 'Europe/Paris')::date + 7)
on conflict (singleton) do nothing;

-- Retire replaced editions from the booster pool while keeping their card IDs
-- for copies from previous previews.
update public.cards set source_id = 'retired-' || source_id
where source = 'manual' and event_only
  and source_id in (
    'christmas-ariana-grande', 'christmas-emilia', 'christmas-stray-kids',
    'christmas-ice-king', 'christmas-rudolph-holiday', 'christmas-winter',
    'christmas-katara', 'christmas-ciri', 'christmas-goofy', 'christmas-ice-spice',
    'christmas-shinobu-kochou', 'christmas-bulma', 'christmas-iu',
    'christmas-tony-tony-chopper', 'christmas-hyouma-chigiri', 'christmas-toshiro-hitsugaya'
  );

with roster(edition_id, base_source, base_id, rarity) as (values
  ('christmas-asta', 'anilist', '123285', 'LR'),
  ('christmas-karina', 'manual', 'manual-e31e3a1afec83b220c464964', 'LR'),
  ('christmas-jon-snow', 'manual', 'manual-0d402a86a7a8037f976eabc5', 'LR'),
  ('christmas-shoto-todoroki', 'anilist', '89220', 'LR'),
  ('christmas-shawn-frost', 'manual', 'manual-3a50c0f75d0f4f0b79bf5d11', 'LR'),
  ('christmas-nezuko', 'anilist', '127518', 'LR'),
  ('christmas-erza-scarlet', 'anilist', '5189', 'LR'),
  ('christmas-batman', 'manual', 'manual-e9973f59413f0ca1afb07ebf', 'LR'),
  ('christmas-makima', 'manual', 'manual-09c5e948958f2bc74fb98f95', 'LR'),
  ('christmas-shanks', 'anilist', '727', 'LR')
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
  if not (select count(*) = 10 and bool_and(rarete_base = 'LR')
    from public.cards where source = 'manual' and starts_with(source_id, 'christmas-') and event_only) then
    raise exception 'CHRISTMAS_ROSTER_INCOMPLETE';
  end if;
end $seed$;

insert into public.card_cosmetic_offers(id, kind, price, for_sale)
values ('christmas_star', 'back', 2500, true)
on conflict (id) do update set price = excluded.price, for_sale = excluded.for_sale;

notify pgrst, 'reload schema';
commit;

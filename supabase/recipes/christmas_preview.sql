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

select public.publish_christmas_cards();

insert into public.card_cosmetic_offers(id, kind, price, for_sale)
values ('christmas_star', 'back', 2500, true)
on conflict (id) do update set price = excluded.price, for_sale = excluded.for_sale;

notify pgrst, 'reload schema';
commit;

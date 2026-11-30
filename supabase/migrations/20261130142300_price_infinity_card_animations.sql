begin;
set local lock_timeout = '3s';

update public.card_cosmetic_offers
set price = case right(id, 4) when '_ssr' then 2000 else 2500 end
where kind = 'animation'
  and (id = 'infinity_lightning' or starts_with(id, 'infinity_lightning_'));

update public.card_cosmetic_offers
set price = case right(id, 4) when '_ssr' then 500 else 1000 end
where kind = 'animation' and starts_with(id, 'infinity_reflection_');

commit;

begin;
set local lock_timeout = '3s';

update public.card_cosmetic_offers
set for_sale = true
where id = 'showcase_frost' and kind = 'animation';

commit;

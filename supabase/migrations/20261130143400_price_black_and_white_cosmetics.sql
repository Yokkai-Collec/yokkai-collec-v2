begin;
set local lock_timeout = '3s';

update public.card_cosmetic_offers as offer
set price = prices.price, for_sale = true
from (values ('silver_screen', 1000), ('violet_dusk', 1500)) as prices(id, price)
where offer.id = prices.id and offer.kind = 'filter';

commit;

begin;
set local lock_timeout = '3s';

update public.card_cosmetic_offers
set price = case right(id, 4) when '_ssr' then 250 else 500 end
where kind = 'animation'
  and id ~ '^frame_halo(_(blue|violet|red|gold|green|black))?_(ssr|lr)$';

commit;

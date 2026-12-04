insert into public.card_cosmetic_offers (id, kind, price)
values
  ('bleach_back', 'back', 1200),
  ('naruto_back', 'back', 1200),
  ('one_piece_back', 'back', 1200)
on conflict (id) do nothing;

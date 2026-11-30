begin;
set local lock_timeout = '3s';

with prices(id, ssr_price) as (
  values
    ('burned_card', 1500),
    ('showcase_vhs', 1500),
    ('showcase_sakura', 1500),
    ('cracked_glass', 1000),
    ('showcase_embers', 1000),
    ('showcase_cyber', 1000),
    ('frame_halo', 500)
), retired as (
  update public.card_cosmetic_offers o
  set for_sale = false
  from prices
  where o.id = prices.id
  returning o.id, o.kind, prices.ssr_price
)
insert into public.card_cosmetic_offers(id, kind, price)
select retired.id || tier.suffix, retired.kind, retired.ssr_price + tier.surcharge
from retired
cross join (values ('_ssr', 0), ('_lr', 500)) as tier(suffix, surcharge)
on conflict (id) do nothing;

create or replace function public.can_equip_card_cosmetic(
  p_cosmetic_id text, p_rarity public.card_rarity, p_is_evolved boolean
) returns boolean
language sql immutable strict set search_path = '' as $$
  select case
    when p_cosmetic_id = 'silver_screen' then p_rarity = 'SSR'
    when p_cosmetic_id = 'violet_dusk' then p_rarity = 'LR'
    when p_cosmetic_id = 'infinity_lightning'
      or starts_with(p_cosmetic_id, 'infinity_lightning_')
      or starts_with(p_cosmetic_id, 'infinity_reflection_')
      then p_is_evolved and p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    when p_cosmetic_id ~ '^(burned_card|showcase_vhs|showcase_sakura|cracked_glass|showcase_embers|showcase_cyber|frame_halo)_(ssr|lr)$'
      then p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    else true
  end;
$$;

commit;

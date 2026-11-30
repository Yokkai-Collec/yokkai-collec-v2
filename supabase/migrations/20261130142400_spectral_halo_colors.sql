begin;
set local lock_timeout = '3s';

insert into public.card_cosmetic_offers(id, kind, price, for_sale)
select 'frame_halo_' || color.name ||
    case offer.id when 'frame_halo_ssr' then '_ssr' else '_lr' end,
  offer.kind, offer.price, offer.for_sale
from public.card_cosmetic_offers offer
cross join (values ('blue'), ('violet'), ('red'), ('gold'), ('green'), ('black')) as color(name)
where offer.id in ('frame_halo_ssr', 'frame_halo_lr')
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
    when p_cosmetic_id ~ '^(burned_card|showcase_vhs|showcase_sakura|cracked_glass|showcase_embers|showcase_cyber|frame_halo(_(blue|violet|red|gold|green|black))?)_(ssr|lr)$'
      then p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    else true
  end;
$$;

commit;

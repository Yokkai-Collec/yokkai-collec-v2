begin;
set local lock_timeout = '3s';

-- Retire the SSR offer while preserving its historical orders.
update public.card_cosmetic_offers
set for_sale = false
where id = 'christmas_frame_ssr' and for_sale;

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
    when p_cosmetic_id = 'christmas_frame_ssr' then false
    when p_cosmetic_id = 'christmas_frame_lr' then p_rarity = 'LR'
    when p_cosmetic_id ~ '^(burned_card|showcase_vhs|showcase_sakura|showcase_love|showcase_sparkles|showcase_frost|showcase_rain|cracked_glass|showcase_embers|showcase_cyber|frame_halo(_(blue|violet|red|gold|green|black))?)_(ssr|lr)$'
      then p_rarity = case right(p_cosmetic_id, 4)
        when '_ssr' then 'SSR'::public.card_rarity else 'LR'::public.card_rarity end
    else true
  end;
$$;

notify pgrst, 'reload schema';
commit;

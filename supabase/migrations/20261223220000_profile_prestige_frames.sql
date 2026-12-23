begin;
set local lock_timeout = '3s';

-- Profile cards supply prestige explicitly, so the client skips the visible
-- card lookup. Return the owner's active rank and frame in the same read.
create or replace function public.profile_card_json(c public.cards, uc public.user_cards)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', c.id, 'name', c.nom, 'category', c.categorie, 'liveFranchise', true,
    'anime', c.franchise, 'rarity', c.rarete_base,
    'image', coalesce(uc.custom_image_url, c.image_url), 'catalogueImage', c.image_url,
    'customImageUrl', uc.custom_image_url, 'prestige', active.stage is not null, 'instanceId', uc.id,
    'obtainedAt', uc.date_obtention, 'shiny', uc.is_shiny, 'isEvolved', uc.is_evolved,
    'isFirstOwner', uc.is_first_owner, 'folderId', uc.folder_id,
    'christmasEffectDisabled', uc.christmas_effect_disabled,
    'cosmetics', coalesce((
      select jsonb_object_agg(e.kind, e.cosmetic_id)
      from public.card_cosmetic_equipment e
      where e.card_id = uc.id and e.user_id = uc.user_id
        and e.kind in ('animation', 'filter', 'finish')
    ), '{}'::jsonb)
  ) || jsonb_strip_nulls(jsonb_build_object(
    'prestigeStage', active.stage,
    'masterCard', case when active.master and public.diamond_eligible(uc.rarity, uc.is_shiny)
      then jsonb_build_object('cardId', c.id, 'frame', 'solstice') end
  ))
  from (
    -- A character can belong to several binders. Only complete binders
    -- contribute to either the rank or the Diamond selection.
    select max(b.stage) as stage, bool_or(f.master) as master
    from public.prestige_frame_sources(uc.user_id, c.id) f
    join public.binder_prestige b on b.user_id = uc.user_id and b.binder_key = f.binder_key
    where public.prestige_binder_complete(uc.user_id, f.binder_key)
  ) active;
$$;

commit;

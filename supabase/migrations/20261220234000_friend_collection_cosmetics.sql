begin;
set local lock_timeout='3s';

-- Only cosmetics are needed here. profile_card_json also checks binder completion
-- for Prestige, which is too expensive per copy in an unpaginated collection.
-- Visible cards already load their frames separately via get_visible_card_prestige.
create or replace function public.get_friend_collection(p_friend_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare player_id uuid:=auth.uid();
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if not public.can_view_collection(player_id,p_friend_id) then
    raise exception 'PROFILE_PRIVATE' using errcode='P0001';
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'instanceId',uc.id,'id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,
    'rarity',c.rarete_base,'image',coalesce(uc.custom_image_url,c.image_url),'catalogueImage',c.image_url,
    'customImageUrl',uc.custom_image_url,'obtainedAt',uc.date_obtention,'shiny',uc.is_shiny,
    'isEvolved',uc.is_evolved,'christmasEffectDisabled',uc.christmas_effect_disabled,
    'isFirstOwner',uc.is_first_owner,'locked',uc.is_locked,'folderId',null,
    'cosmetics',coalesce(eq.cosmetics,'{}'::jsonb)
  ) order by uc.date_obtention desc,uc.id),'[]'::jsonb)
  from public.user_cards uc
  join public.cards c on c.id=uc.card_id
  left join (
    select e.card_id,jsonb_object_agg(e.kind,e.cosmetic_id) as cosmetics
    from public.card_cosmetic_equipment e
    where e.user_id=p_friend_id and e.kind in ('animation','filter','finish')
    group by e.card_id
  ) eq on eq.card_id=uc.id
  where uc.user_id=p_friend_id);
end;
$$;

commit;

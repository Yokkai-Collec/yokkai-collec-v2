begin;

create or replace function public.trade_card_json(p_ids uuid[])
returns jsonb
language sql
stable security definer
set search_path to ''
as $function$
  -- Keep the first position of each ID without scanning the array for every card.
  with requested_cards as (
    select id, min(position) as position
    from unnest(p_ids) with ordinality as input(id, position)
    group by id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'instanceId',uc.id,'id',c.id,'name',c.nom,'category',c.categorie,'liveFranchise',true,'anime',c.franchise,
    'rarity',c.rarete_base,'image',c.image_url,'catalogueImage',c.image_url,'customImageUrl',uc.custom_image_url,
    'shiny',uc.is_shiny,'isEvolved',uc.is_evolved,'isFirstOwner',uc.is_first_owner,
    'obtainedAt',uc.date_obtention,'folderId',uc.folder_id
  ) order by requested.position),'[]'::jsonb)
  from requested_cards requested
  join public.user_cards uc on uc.id=requested.id
  join public.cards c on c.id=uc.card_id
$function$;

commit;

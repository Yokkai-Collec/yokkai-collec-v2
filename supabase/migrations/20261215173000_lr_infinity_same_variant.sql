begin;
set local lock_timeout='5s';
set local statement_timeout='30s';

create or replace function public.evolve_lr_card(p_card_instance_ids uuid[]) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  player_id uuid := auth.uid(); target_card public.cards%rowtype;
  evolved_id uuid; evolved_at timestamptz := clock_timestamp(); inherited_image text; result_shiny boolean;
begin
  perform public.assert_player_not_banned();
  perform set_config('game.progress_action','evolution',true);
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if p_card_instance_ids is null or cardinality(p_card_instance_ids) <> 3
    or array_ndims(p_card_instance_ids) <> 1 or array_lower(p_card_instance_ids,1) <> 1
    or (select count(distinct id) from unnest(p_card_instance_ids) as ids(id)) <> 3 then
    raise exception 'THREE_DISTINCT_LR_COPIES_REQUIRED' using errcode='P0001';
  end if;
  perform owned.id from public.user_cards owned
    where owned.user_id=player_id and owned.id=any(p_card_instance_ids)
    order by owned.id for update;
  select c.* into target_card from public.user_cards owned join public.cards c on c.id=owned.card_id
    where owned.id=p_card_instance_ids[1] and owned.user_id=player_id
      and c.rarete_base='LR' and not owned.is_evolved;
  if not found then raise exception 'INVALID_LR_COPIES' using errcode='P0001'; end if;
  select owned.is_shiny into result_shiny
    from public.user_cards owned
    where owned.id=any(p_card_instance_ids) and owned.user_id=player_id
      and owned.card_id=target_card.id and not owned.is_evolved
    group by owned.is_shiny having count(*)=3;
  if not found then raise exception 'INVALID_LR_COPIES' using errcode='P0001'; end if;
  if exists(select 1 from public.user_cards where id=any(p_card_instance_ids) and is_locked) then
    raise exception 'CARD_LOCKED' using errcode='P0001';
  end if;
  if exists(select 1 from public.auctions where card_instance_id=any(p_card_instance_ids) and status='active') then
    raise exception 'CARD_FROZEN' using errcode='P0001';
  end if;
  select owned.custom_image_url into inherited_image from public.user_cards owned
    where owned.user_id=player_id and owned.id=any(p_card_instance_ids) and owned.custom_image_url is not null
    order by array_position(p_card_instance_ids,owned.id) limit 1;
  delete from public.user_cards where user_id=player_id and id=any(p_card_instance_ids);
  insert into public.user_cards(user_id,card_id,date_obtention,rarity,is_shiny,is_evolved,is_first_owner,custom_image_url)
    values(player_id,target_card.id,evolved_at,'LR',result_shiny,true,false,inherited_image) returning id into evolved_id;
  -- Preserve each original variant's provenance when its first copy is consumed.
  update public.first_lr_copies
  set evolved_instance_id=evolved_id
  where card_instance_id=any(p_card_instance_ids) and evolved_instance_id is null;
  return jsonb_build_object('id',target_card.id,'name',target_card.nom,'category',target_card.categorie,
    'anime',target_card.franchise,'rarity','LR','image',coalesce(inherited_image,target_card.image_url),'catalogueImage',target_card.image_url,
    'customImageUrl',inherited_image,'instanceId',evolved_id,'obtainedAt',evolved_at,'shiny',result_shiny,
    'isEvolved',true,'isFirstOwner',false,'locked',false,'folderId',null);
end; $$;

commit;

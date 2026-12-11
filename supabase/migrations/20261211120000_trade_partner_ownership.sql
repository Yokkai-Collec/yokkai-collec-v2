begin;
set local lock_timeout = '3s';

-- Only variant counts are shared with an accepted friend; locked/listed
-- instance details remain excluded from both selectable inventories.
do $patch$
declare definition text;
begin
  definition := pg_get_functiondef('public.get_trade_context(uuid)'::regprocedure);
  if position($before$'ownedVariants',$before$ in definition) = 0 then
    raise exception 'Missing legacy trade ownership anchor';
  end if;
  definition := replace(definition, $before$'ownedVariants',$before$,
    $after$'friendOwnedVariants',(select coalesce(jsonb_agg(jsonb_build_object(
      'id',owned.card_id,'rarity',owned.rarete_base,'shiny',owned.is_shiny,
      'isEvolved',owned.is_evolved,'count',owned.copies)), '[]'::jsonb)
      from (select uc.card_id,c.rarete_base,uc.is_shiny,uc.is_evolved,count(*) as copies
        from public.user_cards uc join public.cards c on c.id=uc.card_id
        where uc.user_id=p_friend_id
        group by uc.card_id,c.rarete_base,uc.is_shiny,uc.is_evolved) owned),
    'ownedVariants',$after$);
  execute definition;

  definition := pg_get_functiondef('public.get_trade_context_compact(uuid)'::regprocedure);
  if position('where uc.user_id = player_id' in definition) = 0
     or position('from owned o join catalogue c using (card_id)' in definition) = 0 then
    raise exception 'Missing compact trade ownership anchors';
  end if;
  definition := replace(definition,
    'select uc.card_id, uc.is_shiny, uc.is_evolved, count(*) as copies',
    'select uc.user_id, uc.card_id, uc.is_shiny, uc.is_evolved, count(*) as copies');
  definition := replace(definition, 'where uc.user_id = player_id',
    'where uc.user_id in (player_id, p_friend_id)');
  definition := replace(definition, 'group by uc.card_id, uc.is_shiny, uc.is_evolved',
    'group by uc.user_id, uc.card_id, uc.is_shiny, uc.is_evolved');
  definition := replace(definition, 'from owned o join catalogue c using (card_id)',
    'from owned o join catalogue c using (card_id) where o.user_id = player_id');
  definition := replace(definition, $before$'owned', ($before$,
    $after$'friendOwned', (
      select coalesce(json_agg(json_build_array(c.position,
        o.is_shiny::integer + 2 * o.is_evolved::integer, o.copies)), '[]')
      from owned o join catalogue c using (card_id) where o.user_id = p_friend_id
    ),
    'owned', ($after$);
  execute definition;
end;
$patch$;
notify pgrst, 'reload schema';
commit;

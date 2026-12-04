begin;
set local lock_timeout = '3s';

alter table public.user_cards
  add column christmas_effect_disabled boolean not null default false;

-- Reuse the same ownership and listing/trade locks as bought cosmetics.
-- The Christmas setting belongs to the copy and consumes no inventory.
do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.set_card_cosmetic(uuid,text,text)',
      $old$p_kind not in ('animation', 'filter', 'finish')$old$,
      $new$p_kind not in ('animation', 'filter', 'finish', 'christmas')$new$),
    ('public.set_card_cosmetic(uuid,text,text)',
      $old$  if p_cosmetic_id is null then$old$,
      $new$  if p_kind = 'christmas' then
    if p_cosmetic_id is null or p_cosmetic_id not in ('enabled', 'disabled') then
      raise exception 'INVALID_COSMETIC_LOADOUT';
    end if;
    update public.user_cards uc
    set christmas_effect_disabled = (p_cosmetic_id = 'disabled')
    from public.cards c
    where uc.id = p_card_id and uc.user_id = player and c.id = uc.card_id
      and c.event_only and starts_with(c.image_url, '/assets/events/christmas/cards/');
    if not found then raise exception 'COSMETIC_CARD_INELIGIBLE'; end if;
    return public.get_my_card_cosmetics();
  end if;

  if p_cosmetic_id is null then$new$),
    ('public.set_card_cosmetic_loadout(uuid,jsonb)',
      $old$item.key not in ('animation', 'filter', 'finish')$old$,
      $new$item.key not in ('animation', 'filter', 'finish', 'christmas')
      or (item.key = 'christmas' and coalesce(item.value #>> '{}', '') not in ('enabled', 'disabled'))$new$),
    ('public.get_my_card_cosmetics()',
      $old$    'specialEditions', coalesce(($old$,
      $new$    'christmasDisabled', coalesce((
      select jsonb_agg(uc.id order by uc.id)
      from public.user_cards uc
      where uc.user_id = player and uc.christmas_effect_disabled
    ), '[]'::jsonb),
    'specialEditions', coalesce(($new$),
    ('public.collection_ranked_copies(uuid,text,text[],text[],boolean,text,boolean,boolean,text)',
      $old$uc.folder_id,uc.custom_image_url,c.nom$old$,
      $new$uc.folder_id,uc.custom_image_url,uc.christmas_effect_disabled,c.nom$new$),
    ('public.collection_ranked_copies(uuid,text,text[],text[],boolean,text,boolean,boolean,text)',
      $old$'folderId',x.folder_id,'frozen',x.frozen$old$,
      $new$'folderId',x.folder_id,'frozen',x.frozen,'christmasEffectDisabled',x.christmas_effect_disabled$new$),
    ('public.profile_card_json(public.cards,public.user_cards)',
      $old$'isFirstOwner', uc.is_first_owner, 'folderId', uc.folder_id,$old$,
      $new$'isFirstOwner', uc.is_first_owner, 'folderId', uc.folder_id,
    'christmasEffectDisabled', uc.christmas_effect_disabled,$new$),
    ('public.get_friend_collection(uuid)',
      $old$'isEvolved',uc.is_evolved,'isFirstOwner'$old$,
      $new$'isEvolved',uc.is_evolved,'christmasEffectDisabled',uc.christmas_effect_disabled,'isFirstOwner'$new$),
    ('public.trade_card_json(uuid[])',
      $old$'isEvolved',uc.is_evolved,'isFirstOwner'$old$,
      $new$'isEvolved',uc.is_evolved,'christmasEffectDisabled',uc.christmas_effect_disabled,'isFirstOwner'$new$),
    ('public.get_trade_context_compact(uuid)',
      $old$4 * uc.is_first_owner::integer as flags$old$,
      $new$4 * uc.is_first_owner::integer + 8 * uc.christmas_effect_disabled::integer as flags$new$),
    ('public.browse_auctions_page(integer,text,text,text,text,text)',
      $old$c.image_url,uc.is_shiny,uc.is_evolved,$old$,
      $new$c.image_url,uc.is_shiny,uc.is_evolved,uc.christmas_effect_disabled,$new$),
    ('public.browse_auctions_page(integer,text,text,text,text,text)',
      $old$'isEvolved',a.is_evolved,'firstLrCopy'$old$,
      $new$'isEvolved',a.is_evolved,'christmasEffectDisabled',a.christmas_effect_disabled,'firstLrCopy'$new$),
    ('public.list_auctions_page(jsonb,integer)',
      $old$select a.*,uc.is_shiny,uc.is_evolved,c.id$old$,
      $new$select a.*,uc.is_shiny,uc.is_evolved,uc.christmas_effect_disabled,c.id$new$),
    ('public.list_auctions_page(jsonb,integer)',
      $old$'isEvolved',a.is_evolved,'firstLrCopy'$old$,
      $new$'isEvolved',a.is_evolved,'christmasEffectDisabled',a.christmas_effect_disabled,'firstLrCopy'$new$),
    ('public.get_profile_active_auctions(uuid,jsonb,integer)',
      $old$c.image_url,uc.is_shiny,uc.is_evolved$old$,
      $new$c.image_url,uc.is_shiny,uc.is_evolved,uc.christmas_effect_disabled$new$),
    ('public.get_profile_active_auctions(uuid,jsonb,integer)',
      $old$'isEvolved',a.is_evolved)$old$,
      $new$'isEvolved',a.is_evolved,'christmasEffectDisabled',a.christmas_effect_disabled)$new$),
    ('public.list_auctions()',
      $old$'isEvolved',uc.is_evolved,'firstLrCopy'$old$,
      $new$'isEvolved',uc.is_evolved,'christmasEffectDisabled',uc.christmas_effect_disabled,'firstLrCopy'$new$),
    ('public.get_auction(uuid)',
      $old$'isEvolved',uc.is_evolved,'firstLrCopy'$old$,
      $new$'isEvolved',uc.is_evolved,'christmasEffectDisabled',uc.christmas_effect_disabled,'firstLrCopy'$new$),
    ('public.open_christmas_booster(uuid)',
      $old$-- Five cards in each rarity give the first non-guaranteed slot 95% SSR and 5% LR.$old$,
      $new$-- Normalize by the eligible count to keep 95% SSR and 5% LR for the first random slot.$new$),
    ('public.open_christmas_booster(uuid)',
      $old$/ case c.rarete_base when 'LR' then 1.0 else 19.0 end as draw_rank$old$,
      $new$* count(*) over (partition by c.rarete_base)
        / case c.rarete_base when 'LR' then 1.0 else 19.0 end as draw_rank$new$)
  ) as patches(signature, previous, replacement)
  loop
    -- Older local databases can still use the full trade reader.
    if patch.signature = 'public.get_trade_context_compact(uuid)'
      and to_regprocedure(patch.signature) is null then
      continue;
    end if;
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(definition, patch.previous), 1) <> 2 then
      raise exception 'CHRISTMAS_EFFECT_DEFINITION_CHANGED: % (%)', patch.signature, patch.previous;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

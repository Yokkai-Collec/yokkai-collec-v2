begin;
set local lock_timeout = '3s';

-- NULL identifies pre-existing offers that did not advertise any effects.
alter table public.trade_offers add column cosmetic_loadout jsonb;

create function public.trade_cosmetics_for_cards(p_ids uuid[])
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_object_agg(equipment.card_id, equipment.loadout), '{}'::jsonb)
  from (
    select e.card_id, jsonb_object_agg(e.kind, e.cosmetic_id) as loadout
    from public.card_cosmetic_equipment e
    join public.user_cards c on c.id = e.card_id and c.user_id = e.user_id
    where e.card_id = any(p_ids)
    group by e.card_id
  ) equipment
$$;

create function public.trade_cards_with_cosmetics(p_cards jsonb, p_loadouts jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(
    case when p_loadouts ? (entry.card->>'instanceId') then
      entry.card || jsonb_build_object('cosmetics', p_loadouts->(entry.card->>'instanceId'))
    else entry.card end order by entry.position
  ), '[]'::jsonb)
  from jsonb_array_elements(p_cards) with ordinality as entry(card, position)
$$;

create function public.trade_selectable_cards(p_ids uuid[])
returns jsonb language sql stable set search_path = '' as $$
  select public.trade_cards_with_cosmetics(
    public.trade_card_json(p_ids), public.trade_cosmetics_for_cards(p_ids)
  )
$$;

create function public.snapshot_trade_cosmetics()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  owned_cards uuid[];
begin
  -- Serialize with equipment and ownership changes on the cards in the offer.
  owned_cards := array(
    select id from public.user_cards
    where (user_id = new.from_user and id = any(new.offered_card_ids))
       or (user_id = new.to_user and id = any(new.requested_card_ids))
    order by id for update
  );
  new.cosmetic_loadout := public.trade_cosmetics_for_cards(owned_cards);
  return new;
end;
$$;
create trigger snapshot_trade_cosmetics
  before insert on public.trade_offers for each row
  execute function public.snapshot_trade_cosmetics();

revoke all on function public.trade_cosmetics_for_cards(uuid[]),
  public.trade_cards_with_cosmetics(jsonb,jsonb), public.trade_selectable_cards(uuid[]),
  public.snapshot_trade_cosmetics() from public, anon, authenticated, service_role;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_trade_context(uuid)', $before$'ownCards',public.trade_card_json($before$,
      $after$'ownCards',public.trade_selectable_cards($after$
    ),
    (
      'public.get_trade_context(uuid)', $before$'friendCards',public.trade_card_json($before$,
      $after$'friendCards',public.trade_selectable_cards($after$
    ),
    (
      'public.get_trade_context_compact(uuid)', $before$'own', lots.own,$before$,
      $after$'cosmetics', public.trade_cosmetics_for_cards(array(select id from eligible)),
    'own', lots.own,$after$
    ),
    (
      'public.anticheat_settle_trade(public.trade_offers,uuid)',
      $before$  if (select count(*) from public.user_profiles$before$,
      $after$  -- Both inventories are locked. Compare with the effects both parties were shown.
  if p_offer.cosmetic_loadout is not null
    and p_offer.cosmetic_loadout <> public.trade_cosmetics_for_cards(card_ids) then
    raise exception 'TRADE_COSMETICS_CHANGED' using errcode='P0001';
  end if;
  if (select count(*) from public.user_profiles$after$
    ),
    (
      'public.anticheat_settle_trade(public.trade_offers,uuid)',
      $before$  update public.trade_offers set status='accepted'$before$,
      $after$  -- The owner-change trigger released the previous equipment on both sides.
  -- Use the same inventory transfer as auction settlement inside this transaction.
  perform public.transfer_auction_card_cosmetics(
    card.id, lot.sender, lot.recipient, p_offer.cosmetic_loadout->card.id::text
  ) from (values
    (p_offer.offered_card_ids, p_offer.from_user, p_offer.to_user),
    (p_offer.requested_card_ids, p_offer.to_user, p_offer.from_user)
  ) as lot(cards, sender, recipient)
  cross join lateral unnest(lot.cards) as card(id)
  where p_offer.cosmetic_loadout ? card.id::text;
  update public.trade_offers set status='accepted'$after$
    ),
    (
      'public.set_card_cosmetic(uuid,text,text)',
      $before$  if p_cosmetic_id is null then$before$,
      $after$  if exists (select 1 from public.anticheat_trade_card_holds
    where card_id = p_card_id) then
    raise exception 'TRADE_CARD_FROZEN' using errcode='P0001';
  end if;

  if p_cosmetic_id is null then$after$
    )
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(definition, patch.previous), 1) <> 2 then
      raise exception 'TRADE_COSMETICS_DEFINITION_CHANGED: %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

do $patch$
declare
  signature text;
  side text;
  definition text;
  projection text;
begin
  foreach signature in array array[
    'public.list_trade_offers()', 'public.list_trade_offers_page(jsonb,integer)'
  ] loop
    definition := pg_get_functiondef(signature::regprocedure);
    foreach side in array array['offered', 'requested'] loop
      projection := format('coalesce(o.%1$s_cards_snapshot,public.trade_card_json(o.%1$s_card_ids))', side);
      if array_length(string_to_array(definition, projection), 1) <> 2 then
        raise exception 'TRADE_COSMETICS_DEFINITION_CHANGED: %', signature;
      end if;
      definition := replace(definition, projection, format(
        'public.trade_cards_with_cosmetics(%s,o.cosmetic_loadout)', projection
      ));
    end loop;
    execute definition;
  end loop;
end $patch$;

commit;

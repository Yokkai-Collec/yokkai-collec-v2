begin;
set local lock_timeout = '3s';

-- NULL marks auctions created before cosmetics could be included.
alter table public.auctions add column cosmetic_loadout jsonb;

create function public.transfer_auction_card_cosmetics(
  p_card_id uuid, p_seller uuid, p_buyer uuid, p_loadout jsonb
) returns void
language plpgsql volatile strict set search_path = '' as $$
declare
  item record;
  purchase public.card_cosmetic_purchases%rowtype;
  copy_cost bigint;
begin
  -- Settlement has already locked both profiles and changed the card owner.
  -- The ownership trigger clears the previous equipment before we re-equip it.
  for item in select key as kind, value as id
    from jsonb_each_text(p_loadout) order by value
  loop
    select * into strict purchase from public.card_cosmetic_purchases
      where user_id = p_seller and cosmetic_id = item.id for update;

    copy_cost := greatest(1, purchase.price_paid / purchase.quantity);
    if purchase.quantity = 1 then
      delete from public.card_cosmetic_purchases
        where user_id = p_seller and cosmetic_id = item.id;
    else
      update public.card_cosmetic_purchases
        set quantity = purchase.quantity - 1,
            price_paid = greatest(1, purchase.price_paid - copy_cost)
        where user_id = p_seller and cosmetic_id = item.id;
    end if;

    insert into public.card_cosmetic_purchases as inventory
      (user_id, cosmetic_id, quantity, price_paid)
      values (p_buyer, item.id, 1, copy_cost)
      on conflict (user_id, cosmetic_id) do update
        set quantity = inventory.quantity + excluded.quantity,
            price_paid = inventory.price_paid + excluded.price_paid;

    insert into public.card_cosmetic_equipment (card_id, user_id, kind, cosmetic_id)
      values (p_card_id, p_buyer, item.kind, item.id);
  end loop;
end;
$$;
revoke all on function public.transfer_auction_card_cosmetics(uuid, uuid, uuid, jsonb)
  from public, anon, authenticated, service_role;

-- Both entry points lock the card before taking or changing its loadout.
-- Keep all existing listing, cosmetic and settlement checks in place.
do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.create_auction(uuid,integer,integer)',
      $before$insert into public.auctions(card_instance_id,seller_id,starting_price,duration_minutes,ends_at,current_price)
    values(p_card_instance_id,player,p_starting_price,p_duration_minutes,clock_timestamp()+make_interval(mins=>p_duration_minutes),p_starting_price)$before$,
      $after$insert into public.auctions(card_instance_id,seller_id,starting_price,duration_minutes,ends_at,current_price,cosmetic_loadout)
    values(p_card_instance_id,player,p_starting_price,p_duration_minutes,
      clock_timestamp()+make_interval(mins=>p_duration_minutes),p_starting_price,
      coalesce((select jsonb_object_agg(kind,cosmetic_id)
        from public.card_cosmetic_equipment where card_id=p_card_instance_id and user_id=player), '{}'::jsonb))$after$
    ),
    (
      'public.set_card_cosmetic(uuid,text,text)',
      $before$  if p_cosmetic_id is null then$before$,
      $after$  if exists (select 1 from public.auctions
    where card_instance_id = p_card_id and seller_id = player
      and status = 'active' and cosmetic_loadout is not null) then
    raise exception 'CARD_FROZEN';
  end if;

  if p_cosmetic_id is null then$after$
    ),
    (
      'public.settle_expired_auctions()',
      $before$where id=sale.card_instance_id;$before$,
      $after$where id=sale.card_instance_id;
        perform public.transfer_auction_card_cosmetics(
          sale.card_instance_id, sale.seller_id, sale.buyer_id, sale.cosmetic_loadout
        );$after$
    )
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(definition, patch.previous), 1) <> 2 then
      raise exception 'AUCTION_COSMETICS_DEFINITION_CHANGED: %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

-- Attach the listing snapshot to the card returned by each market reader.
do $patch$
declare
  reader record;
  definition text;
  projection text;
begin
  for reader in select * from (values
    ('public.browse_auctions_page(integer,text,text,text,text,text)', 'a'),
    ('public.list_auctions_page(jsonb,integer)', 'a'),
    ('public.get_profile_active_auctions(uuid,jsonb,integer)', 'a'),
    ('public.list_auctions()', 'uc'),
    ('public.get_auction(uuid)', 'uc')
  ) as readers(signature, card_alias)
  loop
    definition := pg_get_functiondef(reader.signature::regprocedure);
    projection := format($sql$'isEvolved',%s.is_evolved$sql$, reader.card_alias);
    if array_length(string_to_array(definition, projection), 1) <> 2 then
      raise exception 'AUCTION_COSMETICS_READER_CHANGED: %', reader.signature;
    end if;
    execute replace(definition, projection, format(
      $sql$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb),%s$sql$, projection
    ));
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

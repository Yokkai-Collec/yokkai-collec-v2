begin;
set local lock_timeout = '3s';

create function public.card_cosmetic_slot(p_kind text, p_id text)
returns text language sql immutable set search_path = '' as $$
  select case
    when p_kind = 'animation' and (
      p_id = 'frame_halo' or starts_with(p_id, 'frame_halo_')
      or p_id = 'infinity_lightning' or starts_with(p_id, 'infinity_lightning_')
      or starts_with(p_id, 'infinity_reflection_')
    ) then 'finish'
    else p_kind
  end
$$;
revoke all on function public.card_cosmetic_slot(text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.card_cosmetic_slot(text,text) to authenticated;

-- A finish stays an animation in the shop and in purchase history.
alter table public.card_cosmetic_equipment
  drop constraint card_cosmetic_equipment_front_only,
  drop constraint card_cosmetic_equipment_cosmetic_id_kind_fkey,
  add column offer_kind text generated always as
    (case when kind = 'finish' then 'animation' else kind end) stored,
  add foreign key (cosmetic_id, offer_kind) references public.card_cosmetic_offers(id, kind);

update public.card_cosmetic_equipment
  set kind = 'finish'
  where public.card_cosmetic_slot(kind, cosmetic_id) = 'finish';

alter table public.card_cosmetic_equipment add constraint card_cosmetic_equipment_front_only
  check (kind in ('animation', 'filter', 'finish') and
    kind = public.card_cosmetic_slot(offer_kind, cosmetic_id));

-- Trades advertised before the migration label the finish as an animation.
create function public.normalize_trade_cosmetic_slots(p_loadouts jsonb)
returns jsonb language sql immutable strict set search_path = '' as $$
  select coalesce(jsonb_object_agg(card.key, (
    select coalesce(jsonb_object_agg(public.card_cosmetic_slot(item.key, item.value), item.value), '{}'::jsonb)
    from jsonb_each_text(card.value) item
  )), '{}'::jsonb)
  from jsonb_each(p_loadouts) card
$$;
revoke all on function public.normalize_trade_cosmetic_slots(jsonb)
  from public, anon, authenticated, service_role;

-- Retain the existing ownership, rarity, inventory and freeze checks.
do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.set_card_cosmetic(uuid,text,text)',
      $old$p_kind not in ('animation', 'filter')$old$,
      $new$p_kind not in ('animation', 'filter', 'finish')$new$),
    ('public.set_card_cosmetic(uuid,text,text)',
      $old$o.kind = p_kind$old$,
      $new$o.kind = case when p_kind = 'finish' then 'animation' else p_kind end
    and public.card_cosmetic_slot(o.kind, o.id) = public.card_cosmetic_slot(p_kind, p_cosmetic_id)$new$),
    ('public.set_card_cosmetic(uuid,text,text)',
      $old$values (p_card_id, player, p_kind, p_cosmetic_id)$old$,
      $new$values (p_card_id, player, public.card_cosmetic_slot(p_kind, p_cosmetic_id), p_cosmetic_id)$new$),
    ('public.transfer_auction_card_cosmetics(uuid,uuid,uuid,jsonb)',
      $old$values (p_card_id, p_buyer, item.kind, item.id)$old$,
      $new$values (p_card_id, p_buyer, public.card_cosmetic_slot(item.kind, item.id), item.id)$new$),
    ('public.profile_card_json(public.cards,public.user_cards)',
      $old$and e.kind in ('animation', 'filter')$old$,
      $new$and e.kind in ('animation', 'filter', 'finish')$new$),
    ('public.anticheat_settle_trade(public.trade_offers,uuid)',
      $old$and p_offer.cosmetic_loadout <> public.trade_cosmetics_for_cards(card_ids)$old$,
      $new$and public.normalize_trade_cosmetic_slots(p_offer.cosmetic_loadout)
      <> public.trade_cosmetics_for_cards(card_ids)$new$)
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(definition, patch.previous), 1) <> 2 then
      raise exception 'COSMETIC_SLOT_DEFINITION_CHANGED: %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end $patch$;

create function public.set_card_cosmetic_loadout(p_card_id uuid, p_changes jsonb)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  change record;
  inventory jsonb;
begin
  perform public.assert_player_not_banned();
  if jsonb_typeof(p_changes) is distinct from 'object'
    or p_changes = '{}'::jsonb then
    raise exception 'INVALID_COSMETIC_LOADOUT';
  end if;
  if exists (
    select 1 from jsonb_each(p_changes) item
    where item.key not in ('animation', 'filter', 'finish')
      or jsonb_typeof(item.value) not in ('null', 'string')
      or item.key <> public.card_cosmetic_slot(item.key, item.value #>> '{}')
  ) or (p_changes->>'animation' is not null and p_changes->>'filter' is not null) then
    raise exception 'INVALID_COSMETIC_LOADOUT';
  end if;

  -- A new lower-row effect replaces the previous animation or filter.
  if p_changes->>'animation' is not null then
    p_changes := p_changes || '{"filter":null}'::jsonb;
  elsif p_changes->>'filter' is not null then
    p_changes := p_changes || '{"animation":null}'::jsonb;
  end if;

  -- Equip the whole preview in one transaction, including any removals.
  for change in select * from jsonb_each_text(p_changes) order by key loop
    inventory := public.set_card_cosmetic(p_card_id, change.key, change.value);
  end loop;
  return inventory;
end;
$$;
revoke all on function public.set_card_cosmetic_loadout(uuid,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.set_card_cosmetic_loadout(uuid,jsonb) to authenticated;

commit;

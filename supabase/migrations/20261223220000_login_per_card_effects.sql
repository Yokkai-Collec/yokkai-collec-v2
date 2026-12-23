begin;
set local lock_timeout = '3s';

-- These are permanent personal unlocks, never products for sale or trade.
insert into public.card_cosmetic_offers(id,kind,price,for_sale)
values ('comet','animation',1,false), ('prism','animation',1,false);

-- Reuse the normal owner, card, rarity, auction and trade locks. Only the
-- copy limit changes for these two ids. Both use the single card effect slot.
do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.daily_login_bonus(text,date,text)',
     $old$where days=state.total and slot='back'$old$,
     $new$where days=state.total and (slot='back' or item in ('comet','prism'))$new$),
    ('public.daily_login_bonus(text,date,text)',
     $old$if slot_name is null then raise exception 'LEGACY_NOT_UNLOCKED'; end if;$old$,
     $new$if slot_name is null or p_title in ('comet','prism') then raise exception 'LEGACY_NOT_UNLOCKED'; end if;$new$),
    ('public.get_my_card_cosmetics()',
     $old$jsonb_object_agg(p.cosmetic_id, jsonb_build_object(
        'quantity', p.quantity, 'available', p.quantity - (
          select count(*) from public.card_cosmetic_equipment e
          where e.user_id = player and e.cosmetic_id = p.cosmetic_id
        )
      ))$old$,
     $new$jsonb_object_agg(p.cosmetic_id, case when p.cosmetic_id in ('comet','prism') then
        jsonb_build_object('quantity',1,'available',1,'unlimited',true)
      else jsonb_build_object(
        'quantity', p.quantity, 'available', p.quantity - (
          select count(*) from public.card_cosmetic_equipment e
          where e.user_id = player and e.cosmetic_id = p.cosmetic_id
        )
      ) end)$new$),
    ('public.set_card_cosmetic(uuid,text,text)',
     $old$if (select count(*) from public.card_cosmetic_equipment e$old$,
     $new$if p_cosmetic_id not in ('comet','prism') and (select count(*) from public.card_cosmetic_equipment e$new$),
    -- Avoid advertising account-bound items in frozen sale/trade snapshots.
    ('public.create_auction(uuid,integer,integer)',
     $old$from public.card_cosmetic_equipment where card_id=p_card_instance_id and user_id=player$old$,
     $new$from public.card_cosmetic_equipment where card_id=p_card_instance_id and user_id=player and cosmetic_id not in ('comet','prism')$new$),
    ('public.fill_market_request(uuid,uuid)',
     $old$from public.card_cosmetic_equipment where card_id=uc.id and user_id=player$old$,
     $new$from public.card_cosmetic_equipment where card_id=uc.id and user_id=player and cosmetic_id not in ('comet','prism')$new$),
    ('public.trade_cosmetics_for_cards(uuid[])',
     $old$where e.card_id = any(p_ids)$old$,
     $new$where e.card_id = any(p_ids) and e.cosmetic_id not in ('comet','prism')$new$),
    ('public.transfer_auction_card_cosmetics(uuid,uuid,uuid,jsonb)',
     $old$from jsonb_each_text(p_loadout) order by value$old$,
     $new$from jsonb_each_text(p_loadout) where value not in ('comet','prism') order by value$new$)
  ) as patches(signature, previous, replacement)
  loop
    select pg_get_functiondef(patch.signature::regprocedure) into definition;
    if strpos(definition,patch.previous) = 0 then
      raise exception 'Unexpected card cosmetic definition: %', patch.signature;
    end if;
    execute replace(definition,patch.previous,patch.replacement);
  end loop;
end
$patch$;

-- Do not apply a previously global effect to any card automatically.
update public.daily_login_rewards
set worn=array_remove(array_remove(worn,'comet'),'prism')
where worn && array['comet','prism'];

insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid,quantity)
select r.user_id,e.item,0,1
from public.daily_login_rewards r join public.login_exclusives() e on r.total>=e.days
where e.item in ('comet','prism')
on conflict (user_id,cosmetic_id) do nothing;

commit;

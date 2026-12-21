begin;
set local lock_timeout = '5s';

-- Capture before the instance can be consumed. The existing detail, notification
-- and push readers already fall back to card_snapshot after ON DELETE SET NULL.
create function public.capture_sold_auction_card() returns trigger
language plpgsql set search_path = '' as $$
begin
  select public.black_market_card_snapshot(u.id,u.card_id,u.rarity,u.is_shiny,u.is_evolved)
    || jsonb_build_object('cosmetics',coalesce(new.cosmetic_loadout,'{}'::jsonb),
                          'christmasEffectDisabled',u.christmas_effect_disabled)
  into new.card_snapshot
  from public.user_cards u where u.id=new.card_instance_id;
  return new;
end $$;
revoke all on function public.capture_sold_auction_card() from public,anon,authenticated,service_role;

create trigger capture_sold_auction_card
before insert or update of status on public.auctions for each row
when (new.status='sold' and new.card_snapshot is null and new.card_instance_id is not null
      and not new.is_mystery and not new.is_black_market and new.buy_request_id is null)
execute function public.capture_sold_auction_card();

-- Only update the snapshot. No settlement, status transitions or notifications.
update public.auctions a
set card_snapshot=public.black_market_card_snapshot(u.id,u.card_id,u.rarity,u.is_shiny,u.is_evolved)
    || jsonb_build_object('cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb),
                          'christmasEffectDisabled',u.christmas_effect_disabled)
from public.user_cards u
where a.status='sold' and not a.is_mystery and not a.is_black_market
  and a.buy_request_id is null and a.card_snapshot is null and a.card_instance_id=u.id;

-- Opening records prove the catalogue identity, but not the historical variant.
-- Never infer a card from the price, the player or the time of sale.
with evidence as (
  select t.auction_id, (array_agg(t.card_instance_id))[1] as instance_id
  from public.regular_pack_card_transfers t
  join public.auctions a on a.id=t.auction_id
  where t.transfer_type='auction_sale' and a.status='sold' and not a.is_mystery
    and not a.is_black_market and a.buy_request_id is null
    and a.card_snapshot is null and a.card_instance_id is null
  group by t.auction_id having count(*)=1
)
update public.auctions a
set card_snapshot=public.black_market_card_snapshot(e.instance_id,c.id,c.rarete_base,null,null)
    || jsonb_build_object('variantUnknown',true,'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb))
from evidence e
join public.regular_pack_opening_cards o on o.card_instance_id=e.instance_id
join public.cards c on c.id=o.card_id
where a.id=e.auction_id and a.card_snapshot is null and a.card_instance_id is null;

-- Preserve the existing permissions and filters, excluding incomplete receipts.
create or replace function public.market_card_sales(p_card uuid,p_rarity text,p_shiny boolean,p_evolved boolean)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('amount',current_price,'date',sold_at,'request',is_request) order by sold_at desc),'[]'::jsonb)
    from (select current_price,ends_at sold_at,buy_request_id is not null is_request from public.auctions
      where status='sold' and not is_mystery and not is_black_market and card_snapshot->>'id'=p_card::text
      and not (card_snapshot ? 'variantUnknown')
      and card_snapshot->>'rarity'=p_rarity and coalesce(card_snapshot->>'shiny','false')=p_shiny::text
      and coalesce(card_snapshot->>'isEvolved','false')=p_evolved::text
      order by ends_at desc limit 10) sales);
end $$;

-- A missing display name alone does not mean an auction is unavailable.
do $$
declare
  original text := pg_get_functiondef('public.list_notifications(integer)'::regprocedure);
  anchor text := 'public.market_request_notification_details(n)';
begin
  if strpos(original,anchor)=0 then raise exception 'Unexpected notification reader'; end if;
  execute replace(original,anchor,anchor || $a$ || case
    when n.type in ('auction_sold','auction_won') and a.status='sold'
      and not a.is_mystery and not a.is_black_market and a.buy_request_id is null
    then jsonb_build_object('auctionUnavailable',c.id is null and a.card_snapshot is null)
    else '{}'::jsonb end$a$);
end $$;

commit;

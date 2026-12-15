begin;
set local lock_timeout = '5s';

-- Keep settlement writes out until the progress hook and historical count are ready.
lock table public.auctions in share row exclusive mode;

insert into public.achievement_catalogue
  (id, titre, description, condition_type, condition_value, condition_categorie, karas_reward, family_key, section, secret, pro_required)
select family || '-' || target, title, description, condition_type, target, null, case family when 'request-buyer' then buyer_reward else seller_reward end, family, 'market', false, false
from (values
  ('request-buyer', 'Request Buyer', 'Buy {target, plural, one {# card} other {# cards}} through your market requests.', 'catalog_market_requests_bought'),
  ('request-seller', 'Request Seller', 'Sell {target, plural, one {# card} other {# cards}} by fulfilling market requests.', 'catalog_market_requests_sold')
) as families(family, title, description, condition_type)
cross join (values (1, 40, 50), (10, 150, 75), (50, 750, 300)) as tiers(target, buyer_reward, seller_reward);

-- Reuse the settlement transition and its existing per-player lock order.
do $migration$
declare
  definition text := pg_get_functiondef('public.capture_game_progress()'::regprocedure);
  anchor text := $anchor$   perform public.advance_player_progress(new.buyer_id,'auctions_won',1,stamp);$anchor$;
begin
  if (length(definition) - length(replace(definition, anchor, ''))) <> length(anchor) then
    raise exception 'MARKET_REQUEST_PROGRESS_ANCHOR_CHANGED';
  end if;
  execute replace(definition, anchor, anchor || $progress$
   if new.buy_request_id is not null then
    perform public.advance_player_progress(new.seller_id,'market_requests_sold',1,stamp);
    perform public.advance_player_progress(new.buyer_id,'market_requests_bought',1,stamp);
   end if;$progress$);
end;
$migration$;

insert into public.user_progress_counters (user_id, metric, value)
select participant.user_id, participant.metric, count(*)
from public.auctions sale
cross join lateral (values
  (sale.seller_id, 'market_requests_sold'),
  (sale.buyer_id, 'market_requests_bought')
) as participant(user_id, metric)
where sale.buy_request_id is not null and sale.status = 'sold' and sale.buyer_id is not null
group by participant.user_id, participant.metric;

commit;


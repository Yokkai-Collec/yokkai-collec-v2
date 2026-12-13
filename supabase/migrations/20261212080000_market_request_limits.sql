begin;
set local lock_timeout='5s';

-- Existing orders retain the expiry shown when their funds were reserved.
alter table public.market_request_config alter column lifetime set default interval '72 hours';
update public.market_request_config set lifetime=interval '72 hours' where singleton;

create index market_request_active_by_buyer on public.market_requests(buyer_id,expires_at)
  where status='open';

-- VOLATILE is intentional: see earlier inserts in the same batch and orders
-- committed while waiting for the per-buyer advisory lock.
create function public.get_active_market_request_count() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare
  player uuid:=auth.uid();
  cutoff timestamptz:=clock_timestamp();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (select count(*)::int from public.market_requests
    where buyer_id=player and status='open' and expires_at>cutoff);
end $$;
revoke all on function public.get_active_market_request_count() from public,anon,authenticated,service_role;
grant execute on function public.get_active_market_request_count() to authenticated;

create or replace function public.reserve_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null, out request_id uuid, out is_new boolean)
language plpgsql set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; card public.cards%rowtype; variant public.card_rarity;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 perform public.lock_market_request_accounts(array[player]);
 if p_price is null or p_price<10 or p_client_key is null or p_shiny is null or p_evolved is null then raise exception 'INVALID_REQUEST'; end if;
 select * into card from public.cards where id=p_card_id;
 if not found then raise exception 'REQUEST_CARD_INVALID'; end if;
 variant:=coalesce(p_rarity::public.card_rarity,card.rarete_base);
 if variant<>card.rarete_base or (p_shiny and variant not in('SSR','LR')) or (p_evolved and not ((variant='SSR' and p_shiny) or variant='LR')) then raise exception 'REQUEST_CARD_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||player::text,0));
 select * into r from public.market_requests where buyer_id=player and client_key=p_client_key;
 if found then
   if (r.card_id,coalesce(r.original_price,r.price),r.rarity,r.is_shiny,r.is_evolved) is distinct from (p_card_id,p_price,variant,p_shiny,p_evolved) then raise exception 'REQUEST_RETRY_MISMATCH'; end if;
   request_id:=r.id; is_new:=false; return;
 end if;
 -- Serialize the supply check with removal of the last copy, including concurrent locks.
 perform pg_advisory_xact_lock_shared(hashtextextended('market-request-supply:'||p_card_id::text,0));
 if not public.market_request_has_seller(player,p_card_id,variant,p_shiny,p_evolved) then
   raise exception 'REQUEST_NO_UNLOCKED_COPY' using detail=p_card_id::text;
 end if;
 select * into r from public.market_requests where buyer_id=player and card_id=p_card_id and rarity=variant
   and is_shiny=p_shiny and is_evolved=p_evolved and status='open' for update;
 if found then
   if r.expires_at>clock_timestamp() then raise exception 'REQUEST_ALREADY_OPEN' using detail=p_card_id::text; end if;
   perform public.close_market_request(r.id,'expired');
 end if;
 -- The buyer's creation lock is already held, and an idempotent retry
 -- has already returned. Count unexpired orders across all binders.
 if public.get_active_market_request_count() >= 250 then
   raise exception 'REQUEST_ACTIVE_LIMIT';
 end if;
 perform public.debit_karas(player,p_price);
 insert into public.market_requests(buyer_id,card_id,rarity,is_shiny,is_evolved,price,client_key,expires_at)
 select player,p_card_id,variant,p_shiny,p_evolved,p_price,p_client_key,clock_timestamp()+lifetime from public.market_request_config
 returning id into request_id;
 if request_id is null then raise exception 'REQUEST_CONFIG_MISSING'; end if;
 is_new:=true;
end $$;

notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout = '5s';

-- Only auctions.ends_at moves. The entry cutoff and the two public clues
-- must stay on the original Paris schedule, even after a flag change.
create function public.mystery_v2_scheduled_end(p_day date) returns timestamptz
language sql immutable strict set search_path = '' as $$
  select (p_day + time '21:00') at time zone 'Europe/Paris'
$$;
revoke all on function public.mystery_v2_scheduled_end(date) from public, anon, authenticated, service_role;

-- Preserve the installed bid RPC, including its access checks, ordered
-- balance locks, refunds, notifications and non-Mystery auction rules.
do $patch$
declare
  definition text;
  patch record;
begin
  for patch in select * from (values
    ('public.mystery_auction_window(timestamptz)'::regprocedure,
     '(d+time ''21:00'') at time zone ''Europe/Paris''',
     'public.mystery_v2_scheduled_end(d)'),
    ('public.mystery_v2_payload(uuid)'::regprocedure,
     'select created_at,ends_at,status=',
     'select created_at,public.mystery_v2_scheduled_end(mystery_day),status='),
    ('public.mystery_v2_payload(uuid)'::regprocedure,
     '''mysteryV2'',jsonb_build_object(''edition'',r.edition,',
     '''hasBid'',exists(select from public.bids where auction_id=p_id and bidder_id=auth.uid()),
      ''mysteryV2'',jsonb_build_object(''scheduledEndsAt'',finish,''edition'',r.edition,'),
    ('public.place_bid(uuid,integer)'::regprocedure,
     'old_price integer; balance integer;',
     'old_price integer; balance integer; mystery_bid_at timestamptz;'),
    ('public.place_bid(uuid,integer)'::regprocedure,
     'if old_buyer=player_id then balance:=public.debit_karas',
     $guard$if sale.is_mystery and exists(select from public.mystery_v2_rounds where auction_id=sale.id) then
    -- Check after acquiring both the auction and balance locks. A request
    -- waiting on either lock cannot enter late or revive a finished auction.
    mystery_bid_at := clock_timestamp();
    if mystery_bid_at >= sale.ends_at then raise exception 'AUCTION_CLOSED'; end if;
    if mystery_bid_at >= public.mystery_v2_scheduled_end(sale.mystery_day) - interval '5 minutes'
      and not exists(select from public.bids where auction_id=sale.id and bidder_id=player_id)
    then raise exception 'MYSTERY_PARTICIPATION_CLOSED'; end if;
  end if;
  if old_buyer=player_id then balance:=public.debit_karas$guard$),
    -- The RPC debits only the difference for the current leader. Their
    -- raise is recorded, but only a change of leader grants response time.
    ('public.place_bid(uuid,integer)'::regprocedure,
     'ends_at=case when late_black_market_bid',
     'ends_at=case when mystery_bid_at is not null and old_buyer=player_id then sale.ends_at
      when mystery_bid_at is not null then greatest(sale.ends_at,mystery_bid_at + interval ''60 seconds'')
      when late_black_market_bid'),
    ('public.place_bid(uuid,integer)'::regprocedure,
     'insert into public.bids(auction_id,bidder_id,amount) values(p_auction_id,player_id,p_amount);',
     'insert into public.bids(auction_id,bidder_id,amount,created_at)
      values(p_auction_id,player_id,p_amount,coalesce(mystery_bid_at,now()));')
  ) as patches(signature,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.signature);
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_V2_FINALE_PATCH_MISSING %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $patch$;
notify pgrst,'reload schema';
commit;

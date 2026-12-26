begin;
set local lock_timeout = '5s';

-- Keep the existing RPCs, wallet locks, ban audit and V1 behaviour. An active
-- round is identified by its own V2 row, not by the next opening's version.
do $patch$
declare
  definition text;
  patch record;
begin
  for patch in select * from (values
    ('public.release_banned_auctions(uuid)'::regprocedure,
     'if sale.seller_id=p_user_id then',
     $ban$if sale.is_mystery and exists(select from public.mystery_v2_rounds where auction_id=sale.id) then
      -- The leader has already been refunded above. Previous bidders were
      -- refunded when outbid. They keep their bids for qualification and must
      -- explicitly bid again. The final DELETE removes only the banned bids.
      declare
        released_at timestamptz := clock_timestamp();
      begin
        if sale.ends_at > released_at and exists(
          select from public.bids where auction_id=sale.id and bidder_id<>p_user_id
        ) then
          sale.ends_at := greatest(sale.ends_at,released_at + interval '60 seconds');
        end if;
        update public.auctions set buyer_id=null,current_price=starting_price,ends_at=sale.ends_at
          where id=sale.id;
        reset_auctions:=reset_auctions+1;
      end;
    elsif sale.seller_id=p_user_id then$ban$),
    ('public.place_bid(uuid,integer)'::regprocedure,
     'mystery_bid_at := clock_timestamp();',
     $bid$-- Serialize a global shutdown with the debit, then sample the time
    -- again in case waiting for the configuration moved us past the deadline.
    perform 1 from public.event_runtime_config where singleton and enabled for share;
    if not found then raise exception 'AUCTION_CLOSED'; end if;
    mystery_bid_at := clock_timestamp();$bid$),
    ('public.create_daily_mystery_auction()'::regprocedure,
     'insert into public.auctions(is_mystery,mystery_day,mystery_slot,starting_price,current_price,duration_minutes,',
     $open$-- The singleton is locked. Recheck after settlement and catalogue
 -- reads, before an opening and its notifications can become visible.
 if not exists(
   select from public.event_runtime_config where singleton and enabled
     and (not mystery_v2_enabled or clock_timestamp() < w.finishes - interval '5 minutes')
 ) then return; end if;
 insert into public.auctions(is_mystery,mystery_day,mystery_slot,starting_price,current_price,duration_minutes,$open$)
  ) as patches(signature,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.signature);
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_V2_ENTRY_PATCH_MISSING %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $patch$;
commit;

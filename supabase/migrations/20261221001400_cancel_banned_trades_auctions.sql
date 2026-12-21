begin;
set local lock_timeout='3s';

-- Fence new commitments until the ban transaction commits. Writers may already
-- hold a card, wallet or auction lock, so never wait on a pending ban here.
create function public.guard_banned_market_participants() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  participants uuid[];
  member uuid;
  unavailable text;
begin
  if tg_table_name='trade_offers' then
    participants:=array[new.from_user,new.to_user];
    unavailable:='TRADE_NOT_PENDING';
  else
    participants:=array[new.seller_id,new.buyer_id];
    unavailable:='AUCTION_CLOSED';
  end if;
  for member in select distinct id from unnest(participants) ids(id) where id is not null order by id loop
    if not pg_try_advisory_xact_lock_shared(hashtextextended('ban-commerce:'||member::text,0)) then
      raise exception using message=unavailable;
    end if;
    if exists(select from auth.users u where u.id=member
       and (to_jsonb(u)->>'banned_until')::timestamptz>now()) then
      if member=auth.uid() then raise exception 'ACCOUNT_BANNED'; end if;
      raise exception using message=unavailable;
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.guard_banned_market_participants() from public,anon,authenticated,service_role;

create trigger guard_banned_trade before insert on public.trade_offers
  for each row when (new.status='pending') execute function public.guard_banned_market_participants();
create trigger guard_banned_auction before insert on public.auctions
  for each row when (new.status='active' and (new.seller_id is not null or new.buyer_id is not null))
  execute function public.guard_banned_market_participants();

create trigger guard_banned_bid before update of buyer_id on public.auctions
  for each row when (new.status='active' and new.buyer_id is not null)
  execute function public.guard_banned_market_participants();

-- Share settlement between manual bans, temporary suspensions and the backfill.
-- Retain completed auction history. Only the leading bidder has funds on hold.
create function public.release_banned_auctions(p_user_id uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
  sale public.auctions%rowtype;
  cancelled_sales integer:=0;
  reset_auctions integer:=0;
  removed_bids integer:=0;
  affected integer;
  refunded_karas bigint:=0;
begin
  for sale in select * from public.auctions
    where status='active' and p_user_id in (seller_id,buyer_id) order by id for update
  loop
    if sale.buyer_id is not null then
      perform public.credit_karas(sale.buyer_id,sale.current_price);
      refunded_karas:=refunded_karas+sale.current_price;
    end if;
    if sale.seller_id=p_user_id then
      delete from public.auctions where id=sale.id;
      update public.user_cards set is_locked=false where id=sale.card_instance_id;
      cancelled_sales:=cancelled_sales+1;
    else
      delete from public.bids where auction_id=sale.id;
      get diagnostics affected=row_count;
      removed_bids:=removed_bids+affected;
      update public.auctions set buyer_id=null,current_price=starting_price where id=sale.id;
      reset_auctions:=reset_auctions+1;
    end if;
  end loop;
  delete from public.bids b using public.auctions a
    where b.bidder_id=p_user_id and a.id=b.auction_id and a.status='active';
  get diagnostics affected=row_count;
  return jsonb_build_object('cancelled_sales',cancelled_sales,'reset_auctions',reset_auctions,
    'removed_bids',removed_bids+affected,'refunded_karas',refunded_karas);
end;
$$;
revoke all on function public.release_banned_auctions(uuid) from public,anon,authenticated,service_role;

create or replace function public.apply_account_ban_core(p_user_id uuid,p_banned boolean,p_actor uuid)
returns void language plpgsql set search_path='' as $$
declare
  totals jsonb:='{"cancelled_sales":0,"reset_auctions":0,"removed_bids":0,"refunded_karas":0}';
begin
  if p_user_id=p_actor then raise exception 'CANNOT_BAN_SELF'; end if;
  if exists(select 1 from public.admin_users where user_id=p_user_id) then raise exception 'CANNOT_BAN_ADMIN'; end if;
  if not exists(select 1 from auth.users where id=p_user_id) then raise exception 'PLAYER_NOT_FOUND'; end if;
  if p_banned then
    perform pg_advisory_xact_lock(hashtextextended('ban-commerce:'||p_user_id::text,0));
    totals:=public.release_banned_auctions(p_user_id);
  end if;
  update auth.users set banned_until=case when p_banned then 'infinity'::timestamptz else null end,
    updated_at=now() where id=p_user_id;
  if p_banned then delete from auth.sessions where user_id=p_user_id; end if;
  insert into public.admin_audit_logs(admin_user_id,action,metadata)
    values(p_actor,case when p_banned then 'player.ban' else 'player.unban' end,
      jsonb_build_object('target_user_id',p_user_id)||totals);
end;
$$;

create function public.close_banned_commerce(p_user_id uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('ban-commerce:'||p_user_id::text,0));
  -- Trade cards are reserved by pending status, not by the player's lock.
  -- Never touch manual locks, evidence, quarantines or their holds.
  with pending as materialized (
    select t.id from public.trade_offers t
    where t.status='pending' and p_user_id in(t.from_user,t.to_user)
      and not exists(select from public.anticheat_quarantines q
        where q.subject_type='trade' and q.subject_id=t.id and q.status in ('PENDING_ANALYSIS','AWAITING_REVIEW'))
    order by t.id for update
  )
  update public.trade_offers t set status='cancelled',updated_at=clock_timestamp()
    from pending p where t.id=p.id and t.status='pending';

  -- The manual path already released its auctions to record audit totals.
  if exists(select from public.auctions where status='active' and p_user_id in(seller_id,buyer_id))
    or exists(select from public.bids b join public.auctions a on a.id=b.auction_id
      where a.status='active' and b.bidder_id=p_user_id) then
    perform public.release_banned_auctions(p_user_id);
  end if;
end;
$$;
revoke all on function public.close_banned_commerce(uuid) from public,anon,authenticated,service_role;

create function public.on_commerce_ban() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (to_jsonb(new)->>'banned_until')::timestamptz>now()
    and (to_jsonb(new)->>'banned_until') is distinct from (to_jsonb(old)->>'banned_until') then
    perform public.close_banned_commerce(new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.on_commerce_ban() from public,anon,authenticated,service_role;
create trigger commerce_ban after update on auth.users
  for each row execute function public.on_commerce_ban();

-- Only the caller's own sanction should cause the browser to sign out.
do $patch$
declare
  signature text;
  source text;
  old_sql text:=$old$raise exception 'ACCOUNT_BANNED' using errcode='P0001';$old$;
begin
  foreach signature in array array['public.anticheat_settle_trade(public.trade_offers,uuid)',
    'public.apply_shared_connection_trade_sanctions(public.trade_offers)']
  loop
    source:=pg_get_functiondef(signature::regprocedure);
    if cardinality(string_to_array(source,old_sql))<>2 then raise exception 'Unexpected trade guard in %',signature; end if;
    execute replace(source,old_sql,$new$perform public.assert_player_not_banned();
    raise exception 'TRADE_NOT_PENDING' using errcode='P0001';$new$);
  end loop;
end;
$patch$;

-- Recheck the live set under lock instead of trusting an old list of IDs.
do $backfill$
declare
  subject uuid;
begin
  for subject in
    with candidates as (
      select unnest(array[from_user,to_user]) id from public.trade_offers where status='pending'
      union select unnest(array[seller_id,buyer_id]) from public.auctions where status='active'
      union select b.bidder_id from public.bids b join public.auctions a on a.id=b.auction_id where a.status='active'
    )
    select u.id from auth.users u join candidates c on c.id=u.id
      where (to_jsonb(u)->>'banned_until')::timestamptz>now()
      order by u.id for update of u
  loop
    perform public.close_banned_commerce(subject);
  end loop;
end;
$backfill$;
commit;

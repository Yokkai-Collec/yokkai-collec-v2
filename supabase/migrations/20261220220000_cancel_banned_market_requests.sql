begin;
set local lock_timeout='3s';

-- Called only by the Auth trigger and the one-time backfill below.
-- Share the creation mutex with reserve_market_request. A creator already
-- waiting for this transaction rechecks the ban after acquiring the mutex.
create function public.cancel_banned_market_requests(owner_id uuid) returns void
language plpgsql set search_path='' as $$
declare
  cancelled uuid[];
  notices uuid[];
  refund integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||owner_id::text,0));

  with locked as materialized (
    select id from public.market_requests
    where buyer_id=owner_id and status='open' order by id for update
  ), closed as (
    update public.market_requests r set status='cancelled',closed_at=clock_timestamp()
    from locked l where r.id=l.id and r.status='open'
    returning r.id,r.price
  )
  select array_agg(id),sum(price)::integer into cancelled,refund from closed;

  if refund is not null then
    perform public.credit_karas(owner_id,refund);
  end if;

  -- Wait out any delivery in progress before collecting its notification IDs.
  delete from public.market_request_alert_queue where buyer_id=owner_id;
  if cancelled is null then return; end if;
  select array_agg(n.id order by n.id) into notices
  from (
    select id from public.notifications
    where type='market_request_open' and id in (
      select notice_id from public.market_request_alert_items where request_id=any(cancelled)
    ) order by id for update
  ) n;
  if notices is null then return; end if;

  delete from public.market_request_alert_items
    where notice_id=any(notices) and request_id=any(cancelled);

  -- Free the 24h throttle for affected cards unless another live offer
  -- for the same card is still attached to that seller's notification.
  delete from public.market_request_notification_limits l
    where l.notice_id=any(notices)
      and l.card_id in (select card_id from public.market_requests where id=any(cancelled))
      and not exists (
        select from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
        where i.notice_id=l.notice_id and r.card_id=l.card_id and r.status='open' and r.expires_at>now()
      );

  -- Limits have no FK to notifications. An orphaned throttle would suppress
  -- a later legitimate offer even though there is no alert to refresh.
  with empty_notices as (
    delete from public.notifications n where n.id=any(notices) and not exists (
      select from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
      where i.notice_id=n.id and r.status='open' and r.expires_at>now()
    ) returning n.id
  )
  delete from public.market_request_notification_limits where notice_id in (select id from empty_notices);

  -- Preserve the notice, its read state and the other buyers in mixed groups.
  update public.notifications n set reference_id=(
    select r.id from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
    where i.notice_id=n.id and r.status='open' and r.expires_at>now()
    order by r.created_at desc,r.id limit 1
  ) where n.id=any(notices) and n.reference_id=any(cancelled);
end;
$$;
revoke all on function public.cancel_banned_market_requests(uuid) from public,anon,authenticated,service_role;

create function public.on_market_buyer_ban() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (to_jsonb(new)->>'banned_until')::timestamptz>now()
     and (to_jsonb(new)->>'banned_until') is distinct from (to_jsonb(old)->>'banned_until') then
    perform public.cancel_banned_market_requests(new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.on_market_buyer_ban() from public,anon,authenticated,service_role;

create trigger market_buyer_ban after update on auth.users
  for each row execute function public.on_market_buyer_ban();

do $patch$
declare
  source text:=pg_get_functiondef('public.reserve_market_request(uuid,integer,uuid,boolean,boolean,text)'::regprocedure);
  mutex text:=$sql$perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||player::text,0));$sql$;
begin
  if cardinality(string_to_array(source,mutex))<>2 then raise exception 'Unexpected request creation mutex'; end if;
  execute replace(source,mutex,mutex||E'\n  perform public.assert_player_not_banned();');
end;
$patch$;

-- Lock the Auth rows in a deterministic order, rechecking active bans.
do $backfill$
declare
  buyer uuid;
begin
  for buyer in
    select u.id from auth.users u
    where (to_jsonb(u)->>'banned_until')::timestamptz>now()
      and exists(select from public.market_requests r where r.buyer_id=u.id and r.status='open')
    order by u.id for update
  loop
    perform public.cancel_banned_market_requests(buyer);
  end loop;
end;
$backfill$;
commit;

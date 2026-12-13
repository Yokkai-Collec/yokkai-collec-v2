begin;
set local lock_timeout='5s';

-- The private request history is the source of truth for amounts and card names.
alter table public.market_requests add column refund_notice_id uuid;
create index market_request_refund_notice on public.market_requests(refund_notice_id)
  where refund_notice_id is not null;
update public.market_requests r set refund_notice_id=n.id from public.notifications n
  where n.type in ('market_request_locked','market_request_unavailable')
    and n.reference_id=r.id and n.user_id=r.buyer_id and r.status='cancelled';

create or replace function public.refund_unavailable_market_requests() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  r public.market_requests%rowtype;
  notice uuid;
  reason text := 'market_request_unavailable';
begin
  if tg_op='UPDATE' and new.is_locked then reason:='market_request_locked'; end if;
  -- After waiting, the following statement takes a fresh snapshot of other owners.
  perform pg_advisory_xact_lock(hashtextextended('market-request-supply:'||old.card_id::text,0));
  for r in
    select m.* from public.market_requests m
    where m.status='open' and m.card_id=old.card_id and m.buyer_id<>old.user_id
      and m.rarity=old.rarity and m.is_shiny=old.is_shiny and m.is_evolved=old.is_evolved
      and not public.market_request_has_unlocked_copy(m.buyer_id,m.card_id,m.rarity,m.is_shiny,m.is_evolved)
    order by m.buyer_id,m.id for update
  loop
    if r.expires_at<=clock_timestamp() then
      perform public.close_market_request(r.id,'expired');
    else
      perform public.close_market_request(r.id,'cancelled');
      -- The credit above holds the buyer's wallet lock until commit, including
      -- simultaneous last locks on different cards. Keep the first timestamp
      -- and read receipt so updates neither dispatch a push nor reopen a dialog.
      select id into notice from public.notifications
        where user_id=r.buyer_id and type in ('market_request_locked','market_request_unavailable')
          and created_at > clock_timestamp()-interval '1 hour'
        order by created_at desc limit 1 for update;
      if notice is null then
        insert into public.notifications(user_id,type,reference_id,created_at)
          values(r.buyer_id,reason,r.id,clock_timestamp()) returning id into notice;
      else
        -- Wake the existing Realtime subscription once per transaction.
        if not exists(select 1 from public.notifications where id=notice and xmin=pg_current_xact_id()::xid) then
          update public.notifications set reference_id=r.id where id=notice;
        end if;
      end if;
      update public.market_requests set refund_notice_id=notice where id=r.id;
    end if;
  end loop;
  return null;
end $$;

create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then coalesce((
      select jsonb_build_object('cardName',c.nom,'karaAmount',r.price)
      from public.market_requests r join public.cards c on c.id=r.card_id
      where r.id=p_notification.reference_id
    ),'{}'::jsonb)
    when p_notification.type in ('market_request_locked','market_request_unavailable') then (
      select jsonb_build_object(
        'cardName',min(c.nom),'karaAmount',sum(r.price),
        'refundCards',jsonb_agg(jsonb_build_object('name',c.nom,'amount',r.price) order by r.closed_at,r.id)
      ) from public.market_requests r join public.cards c on c.id=r.card_id
      where r.refund_notice_id=p_notification.id and r.buyer_id=p_notification.user_id and r.status='cancelled'
    )
    else '{}'::jsonb end
$$;

notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout='5s';

create table public.market_request_alert_queue (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null references auth.users(id) on delete cascade,
  request_ids uuid[] not null,
  ready_at timestamptz not null default clock_timestamp(),
  attempts integer not null default 0
);
create index market_request_alert_ready on public.market_request_alert_queue(ready_at,id);
alter table public.market_request_alert_queue enable row level security;
revoke all on public.market_request_alert_queue from public,anon,authenticated,service_role;

create or replace function public.request_alert_matches(p_player uuid,r public.market_requests)
returns boolean language plpgsql stable set search_path='' as $$
begin
  return not exists(select 1 from public.market_request_preferences pref where pref.user_id=p_player and (
    (cardinality(pref.alert_rarities)>0 and r.rarity::text<>all(pref.alert_rarities))
    or (cardinality(pref.excluded_licenses)>0 and exists(
      select 1 from unnest(pref.excluded_licenses) x where
        exists(select 1 from public.cards c where c.id=r.card_id and lower(c.franchise)=lower(x))
        or exists(select 1 from public.card_franchises f where f.card_id=r.card_id and lower(f.franchise)=lower(x))))
    or (pref.best_only and exists(select 1 from public.market_requests b where
      (b.card_id,b.rarity,b.is_shiny,b.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
      and b.status='open' and b.expires_at>now() and b.buyer_id<>p_player
      and (b.price>r.price or (b.price=r.price and (b.created_at,b.id)<(r.created_at,r.id)))
      and not public.users_blocked(p_player,b.buyer_id)))
  ));
end $$;

create or replace function public.notify_market_request_sellers(p_ids uuid[]) returns void
language plpgsql set search_path='' as $$
begin
  if cardinality(p_ids)=0 then return; end if;

  -- One inbox entry per buyer per hour, even when hundreds of cards are requested together.
  insert into public.notifications(user_id,type,reference_id)
  select distinct on (b.buyer_id) b.buyer_id,'market_request_outbid',b.id
    from public.market_requests r join public.market_requests b
      on (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(b.card_id,b.rarity,b.is_shiny,b.is_evolved)
    join public.market_request_preferences p on p.user_id=b.buyer_id and p.notify_outbid
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and b.buyer_id<>r.buyer_id
      and b.status='open' and b.expires_at>now() and b.price<r.price
      and not public.users_blocked(b.buyer_id,r.buyer_id)
      and not exists(select 1 from public.notifications n where n.user_id=b.buyer_id
        and n.type='market_request_outbid' and n.created_at>now()-interval '1 hour')
      and public.request_competing_price(b.buyer_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)=r.price
    order by b.buyer_id,r.price desc,b.id on conflict do nothing;
  insert into public.market_request_alert_queue(buyer_id,request_ids) values(auth.uid(),p_ids);
end $$;

create or replace function public.deliver_market_request_alerts(p_ids uuid[]) returns void
language plpgsql set search_path='' as $$
declare
  recipient record;
  fresh uuid[];
  notice uuid;
  previous record;
  favorites text[];
begin
  if cardinality(p_ids)=0 then return; end if;

  for recipient in
    select u.user_id,array_agg(distinct r.id) ids
    from public.market_requests r join public.user_cards u
      on (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    left join public.market_request_preferences pref on pref.user_id=u.user_id
    where r.id=any(p_ids) and r.buyer_id=auth.uid() and u.user_id<>r.buyer_id
      and r.status='open' and r.expires_at>clock_timestamp() and coalesce(pref.enabled,true) and public.request_alert_matches(u.user_id,r)
      and public.market_request_copy_eligible(u) and r.price>=coalesce(pref.minimum_price,10)
      and (not coalesce(pref.duplicates_only,false) or public.request_inventory_count(u.user_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>1)
    group by u.user_id
    order by u.user_id
  loop
    -- Evaluate visibility once per recipient, not once per matching copy.
    if not public.wall_actor_visible(recipient.user_id)
       or public.users_blocked(auth.uid(),recipient.user_id) then continue; end if;
    -- Any favorite binder wins, even when the card belongs to several.
    if exists(select 1 from public.binder_favorite_preferences where user_id=recipient.user_id)
       or exists(select 1 from public.panini_album_favorites where user_id=recipient.user_id) then
      favorites:=array(select binder_key from public.binder_favorite_keys(recipient.user_id));
      select array_agg(r.id) into recipient.ids from public.market_requests r
        where r.id=any(recipient.ids) and not exists(
          select 1 from public.catalogue_binder_links l
          where l.card_id=r.card_id and l.binder_key=any(favorites));
      if recipient.ids is null then continue; end if;
    end if;
    -- Different buyers may target the same seller concurrently.
    perform pg_advisory_xact_lock(hashtextextended('market-request-alert:'||recipient.user_id::text,0));
    -- Reuse the prior notification for this seller/card, including after it was read.
    for previous in
      select l.notice_id,array_agg(r.id) ids from public.market_requests r
      join public.market_request_notification_limits l on l.card_id=r.card_id and l.user_id=recipient.user_id
      join public.notifications n on n.id=l.notice_id and n.user_id=l.user_id
      where r.id=any(recipient.ids) and l.notified_at>clock_timestamp()-interval '24 hours'
      group by l.notice_id order by l.notice_id
    loop
      update public.notifications set reference_id=reference_id where id=previous.notice_id;
      if found then
        insert into public.market_request_alert_items(notice_id,request_id) select previous.notice_id,unnest(previous.ids) on conflict do nothing;
      end if;
    end loop;
    with allowed as (
      insert into public.market_request_notification_limits(user_id,card_id,notified_at)
        select recipient.user_id,card_id,clock_timestamp() from public.market_requests
        where id=any(recipient.ids) group by card_id
      on conflict(user_id,card_id) do update set notified_at=excluded.notified_at
        where market_request_notification_limits.notified_at<=clock_timestamp()-interval '24 hours'
      returning card_id
    )
    select array_agg(r.id order by r.price desc,r.id) into fresh
      from public.market_requests r join allowed using(card_id) where r.id=any(recipient.ids);
    if fresh is null then continue; end if;

    select id into notice from public.notifications
      where user_id=recipient.user_id and type='market_request_open'
        and created_at>clock_timestamp()-interval '1 hour'
      order by created_at desc limit 1 for update;
    if notice is null then
      insert into public.notifications(user_id,type,reference_id,created_at)
        values(recipient.user_id,'market_request_open',fresh[1],clock_timestamp()) returning id into notice;
    else
      -- Realtime refreshes the bell. Keeping created_at and read_at avoids
      -- another push and a new unread badge for a previously opened group.
      update public.notifications set reference_id=fresh[1] where id=notice;
    end if;
    if notice is not null then
      insert into public.market_request_alert_items(notice_id,request_id) select notice,unnest(fresh) on conflict do nothing;
      update public.market_request_notification_limits set notice_id=notice
        where user_id=recipient.user_id and card_id in (select card_id from public.market_requests where id=any(fresh));
    end if;
  end loop;
end $$;
revoke all on function public.deliver_market_request_alerts(uuid[]) from public,anon,authenticated,service_role;

create function public.process_market_request_alerts() returns integer
language plpgsql set search_path='' as $$
declare
  job record;
  ids uuid[];
  old_subject text:=current_setting('request.jwt.claim.sub',true);
  processed integer:=0;
begin
  for job in select * from public.market_request_alert_queue
    where ready_at<=statement_timestamp() order by ready_at,id limit 20 for update skip locked
  loop
    begin
      select array_agg(r.id) into ids from public.market_requests r
      where r.id=any(job.request_ids) and r.buyer_id=job.buyer_id
        and r.status='open' and r.expires_at>clock_timestamp();
      if ids is not null then
        -- Visibility helpers evaluate the original buyer, never the cron owner.
        perform set_config('request.jwt.claim.sub',job.buyer_id::text,true);
        perform public.deliver_market_request_alerts(ids);
        perform set_config('request.jwt.claim.sub',coalesce(old_subject,''),true);
      end if;
      delete from public.market_request_alert_queue where id=job.id;
      processed:=processed+1;
    exception when others then
      -- Roll back all notices for this batch before deferring it.
      update public.market_request_alert_queue set attempts=attempts+1,
        ready_at=clock_timestamp()+make_interval(secs=>least(300,5*(attempts+1)))
        where id=job.id;
      raise warning 'MARKET_ALERT_DEFERRED % % %',job.id,sqlstate,sqlerrm;
    end;
    exit when clock_timestamp()-statement_timestamp()>interval '2 seconds';
  end loop;
  return processed;
end $$;
revoke all on function public.process_market_request_alerts() from public,anon,authenticated,service_role;
select cron.schedule('market-request-alerts','2 seconds','select public.process_market_request_alerts()');
commit;

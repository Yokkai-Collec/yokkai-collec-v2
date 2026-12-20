begin;
set local lock_timeout='5s';

alter table public.market_request_alert_queue
  add column retry_sellers uuid[],
  add column failed_at timestamptz;
-- Give existing deferred batches a fresh budget under the fixed delivery logic.
update public.market_request_alert_queue set attempts=0,ready_at=clock_timestamp() where attempts>0;
drop function public.deliver_market_request_alerts(uuid[]);

create or replace function public.try_market_request_alerts(p_ids uuid[],p_sellers uuid[]) returns uuid[]
language plpgsql set search_path='' as $$
declare
  failed uuid[]:='{}';
  recipient record;
  fresh uuid[];
  notice uuid;
  previous record;
  favorites text[];
begin
  if cardinality(p_ids)=0 then return failed; end if;

  for recipient in
    select u.user_id,array_agg(distinct r.id) ids
    from public.market_requests r join public.user_cards u
      on (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
    left join public.market_request_preferences pref on pref.user_id=u.user_id
    where (p_sellers is null or u.user_id=any(p_sellers))
      and r.id=any(p_ids) and r.buyer_id=auth.uid() and u.user_id<>r.buyer_id
      and r.status='open' and r.expires_at>clock_timestamp() and coalesce(pref.enabled,true) and public.request_alert_matches(u.user_id,r)
      and public.market_request_copy_eligible(u) and r.price>=coalesce(pref.minimum_price,10)
      and (not coalesce(pref.duplicates_only,false) or public.request_inventory_count(u.user_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)>1)
    group by u.user_id
    order by u.user_id
  loop
    begin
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
      -- A replay after the cooldown must not create another group or push.
      select array_agg(id) into recipient.ids from unnest(recipient.ids) as offer(id)
      where not exists(
        select 1 from public.market_request_alert_items i
        join public.notifications n on n.id=i.notice_id
        where i.request_id=offer.id and n.user_id=recipient.user_id and n.type='market_request_open'
      );
      if recipient.ids is null then continue; end if;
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
          and (reference_id=fresh[1] or created_at>clock_timestamp()-interval '1 hour')
        order by (reference_id=fresh[1]) desc nulls last,created_at desc limit 1 for update;
      if notice is null then
        insert into public.notifications(user_id,type,reference_id,created_at)
          values(recipient.user_id,'market_request_open',fresh[1],clock_timestamp())
          on conflict(user_id,type,reference_id) do update set reference_id=excluded.reference_id
          returning id into notice;
      else
        -- Realtime refreshes the bell. Keeping created_at and read_at avoids
        -- another push and a new unread badge for a previously opened group.
        update public.notifications set reference_id=reference_id where id=notice;
      end if;
      if notice is not null then
        insert into public.market_request_alert_items(notice_id,request_id) select notice,unnest(fresh) on conflict do nothing;
        update public.market_request_notification_limits set notice_id=notice
          where user_id=recipient.user_id and card_id in (select card_id from public.market_requests where id=any(fresh));
      end if;
    exception when others then
      failed:=array_append(failed,recipient.user_id);
      raise warning 'MARKET_ALERT_RECIPIENT_DEFERRED %',sqlstate;
    end;
  end loop;
  return failed;
end $$;
revoke all on function public.try_market_request_alerts(uuid[],uuid[]) from public,anon,authenticated,service_role;

create or replace function public.process_market_request_alerts() returns integer
language plpgsql set search_path='' as $$
declare
  job record;
  ids uuid[];
  failed uuid[];
  old_subject text:=current_setting('request.jwt.claim.sub',true);
  processed integer:=0;
  retry_at timestamptz;
begin
  -- Keep exhausted jobs for manual replay for at most one request lifetime.
  delete from public.market_request_alert_queue where id in (
    select id from public.market_request_alert_queue where failed_at<now()-interval '3 days'
    limit 20 for update skip locked
  );
  for job in select * from public.market_request_alert_queue
    where failed_at is null and ready_at<=statement_timestamp()
    order by ready_at,id limit 20 for update skip locked
  loop
    ids:=null;
    failed:='{}';
    begin
      select array_agg(r.id) into ids from public.market_requests r
      where r.id=any(job.request_ids) and r.buyer_id=job.buyer_id
        and r.status='open' and r.expires_at>clock_timestamp();
      if ids is not null then
        perform set_config('request.jwt.claim.sub',job.buyer_id::text,true);
        failed:=public.try_market_request_alerts(ids,job.retry_sellers);
        perform set_config('request.jwt.claim.sub',coalesce(old_subject,''),true);
      end if;
    exception when others then
      -- A batch-level failure rolls back only this job, including the JWT setting.
      failed:=job.retry_sellers;
      ids:=coalesce(ids,job.request_ids);
      raise warning 'MARKET_ALERT_DEFERRED %',sqlstate;
    end;
    if cardinality(failed)=0 then
      delete from public.market_request_alert_queue where id=job.id;
      processed:=processed+1;
    else
      retry_at:=clock_timestamp()+make_interval(secs=>least(300,15*(2^job.attempts)::integer));
      if job.attempts=1 and cardinality(ids)>1 then
        -- A malformed offer must not starve other offers to the same seller.
        insert into public.market_request_alert_queue(buyer_id,request_ids,retry_sellers,attempts,ready_at)
          select job.buyer_id,array[id],failed,2,retry_at from unnest(ids) offer(id);
        delete from public.market_request_alert_queue where id=job.id;
      else
        update public.market_request_alert_queue set attempts=attempts+1,
          retry_sellers=failed,request_ids=ids,ready_at=retry_at,
          failed_at=case when attempts>=5 then clock_timestamp() end
          where id=job.id;
      end if;
    end if;
    exit when clock_timestamp()-statement_timestamp()>interval '2 seconds';
  end loop;
  return processed;
end $$;
revoke all on function public.process_market_request_alerts() from public,anon,authenticated,service_role;
commit;

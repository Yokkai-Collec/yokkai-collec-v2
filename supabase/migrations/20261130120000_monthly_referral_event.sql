begin;
set local lock_timeout='5s';

-- The current edition gains two weeks and ends on the monthly reset (15th, 19:00 UTC).
-- settled_at is cleared in case the previous end already settled; rewards stay idempotent.
update public.referral_events set ends_at='2026-12-15 19:00:00+00',settled_at=null
 where slug='recruiter-2026-11';

-- Monthly editions: when the latest edition ends, the worker opens the next one
-- for one month (15th to 15th, UTC) with the same milestones.
do $migration$
declare definition text; marker text:=$m$perform pg_advisory_xact_lock(hashtextextended('referral-event-settlement',0));$m$;
begin
 definition:=pg_get_functiondef('public.settle_referral_events()'::regprocedure);
 if (length(definition)-length(replace(definition,marker,'')))/length(marker)<>1 then
  raise exception 'MONTHLY_REFERRAL_EVENT_PATCH_MISMATCH';
 end if;
 execute replace(definition,marker,marker||$new$
 with latest as (select * from public.referral_events order by starts_at desc limit 1),
 created as (
  insert into public.referral_events(slug,starts_at,ends_at)
  select 'recruiter-'||to_char(l.ends_at at time zone 'UTC','YYYY-MM'),l.ends_at,
   ((l.ends_at at time zone 'UTC')+interval '1 month') at time zone 'UTC'
  from latest l where l.ends_at<=now() returning id)
 insert into public.referral_event_tiers(event_id,threshold,karas,lr_cards,recruiter_badge)
 select c.id,t.threshold,t.karas,t.lr_cards,t.recruiter_badge
 from created c cross join latest l join public.referral_event_tiers t on t.event_id=l.id;$new$);
end;
$migration$;

commit;

begin;
set local lock_timeout='3s';

-- Only the highest historical month is needed. The remaining rows are
-- durable receipts, independent of the lifetime of inbox items.
create table public.pro_badge_unlocks (
  user_id uuid not null references auth.users(id) on delete cascade,
  badge_month smallint not null check (badge_month between 0 and 12),
  notification_ref uuid not null unique default gen_random_uuid(),
  primary key(user_id,badge_month)
);
alter table public.pro_badge_unlocks enable row level security;
revoke all on public.pro_badge_unlocks from public,anon,authenticated,service_role;

-- Include lapsed subscribers: coming back must not replay earned badges.
insert into public.pro_badge_unlocks(user_id,badge_month)
select player,least(12,(public.pro_loyalty_months(player)->>'proMonths')::integer)
from (select distinct user_id as player from public.pro_loyalty_periods) history;

do $types$
declare previous text;
begin
  select pg_get_expr(conbin,conrelid) into strict previous from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute format('alter table public.notifications add constraint notifications_type_check
    check (type = %L or (%s)) not valid','pro_badge_unlocked',previous);
end;
$types$;

-- Both bell endpoints refresh progress. Keep the existing achievement
-- throttling separate: anniversaries can pass without a billing event.
alter function public.refresh_notification_achievements(uuid)
  rename to refresh_catalogue_notification_achievements;
create function public.refresh_notification_achievements(player uuid) returns void
language plpgsql volatile security invoker set search_path='' as $$
declare
  previous integer;
  earned integer;
begin
  perform public.refresh_catalogue_notification_achievements(player);
  if not exists (select 1 from public.pro_loyalty_periods where user_id=player) then return; end if;
  select coalesce(max(badge_month),-1) into previous
    from public.pro_badge_unlocks where user_id=player;
  if previous>=12 or not public.billing_has_game_pro(player) then return; end if;
  earned := least(12,(public.pro_loyalty_months(player)->>'proMonths')::integer);
  if earned<=previous then return; end if;

  -- Two tabs may refresh together. Only the transaction that claims
  -- a month inserts its notification, including Azur on first activation.
  with fresh as (
    insert into public.pro_badge_unlocks(user_id,badge_month)
    select player,m from generate_series(previous+1,earned) m order by m
    on conflict (user_id,badge_month) do nothing
    returning user_id,notification_ref,badge_month
  )
  insert into public.notifications(user_id,type,reference_id)
    select user_id,'pro_badge_unlocked',notification_ref from fresh order by badge_month;
end;
$$;
revoke all on function public.refresh_notification_achievements(uuid)
  from public,anon,authenticated,service_role;

alter function public.progress_notification_details(public.notifications)
  rename to non_pro_progress_notification_details;
create function public.progress_notification_details(note public.notifications) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if note.type='pro_badge_unlocked' then
    return jsonb_build_object('proBadgeMonth',(
      select badge_month from public.pro_badge_unlocks
      where notification_ref=note.reference_id and user_id=note.user_id
    ));
  end if;
  return public.non_pro_progress_notification_details(note);
end;
$$;
revoke all on function public.progress_notification_details(public.notifications)
  from public,anon,authenticated,service_role;
alter table public.notifications validate constraint notifications_type_check;
commit;

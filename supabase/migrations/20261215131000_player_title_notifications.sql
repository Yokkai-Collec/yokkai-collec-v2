begin;
set local lock_timeout='3s';

-- One UUID per title fits the existing unique (user_id,type,reference_id)
-- without duplicating localized labels or changing the notifications payload.
alter table public.player_title_catalog
  add column notification_ref uuid not null default gen_random_uuid() unique;

do $types$
declare previous text;
begin
  select pg_get_expr(conbin,conrelid) into strict previous from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute format('alter table public.notifications add constraint notifications_type_check
    check (type = %L or (%s)) not valid','player_title_unlocked',previous);
end;
$types$;

-- Both the bell and Web Push use this projection.
create or replace function public.progress_notification_details(note public.notifications) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if note.type = 'player_title_unlocked' then
    return jsonb_build_object('titleId', (
      select id from public.player_title_catalog where notification_ref=note.reference_id
    ));
  elsif note.type = 'mission_completed' then
    return (
      select jsonb_strip_nulls(jsonb_build_object(
        'missionMetric', definition.metric,
        'missionTarget', definition.target,
        'missionPeriod', definition.period,
        'missionPoints', note.mission_points,
        'missionReward', note.mission_reward
      ))
      from public.mission_definitions definition
      where definition.id = note.mission_id
    );
  elsif note.type = 'catalogue_achievement_completed' then
    return (
      select jsonb_build_object(
        'referenceId', achievement.id,
        'achievementName', achievement.titre,
        'achievementFamily', achievement.family_key,
        'achievementTarget', achievement.condition_value,
        'achievementCategory', achievement.condition_categorie
      )
      from public.achievement_catalogue achievement
      where achievement.id = note.catalogue_achievement_id
    );
  end if;
  return '{}'::jsonb;
end;
$$;
revoke all on function public.progress_notification_details(public.notifications)
  from public,anon,authenticated,service_role;

create function public.notify_player_title_unlocked() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.notifications(user_id,type,reference_id)
    select new.user_id,'player_title_unlocked',notification_ref
    from public.player_title_catalog where id=new.title_id
    on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.notify_player_title_unlocked() from public,anon,authenticated,service_role;

-- Do not replay old unlocks or notify players about starter titles.
create trigger notify_player_title_unlocked after insert on public.player_title_unlocks
  for each row when (new.seen_at is null and new.title_id not in ('collector','explorer','reseller'))
  execute function public.notify_player_title_unlocked();

commit;

-- Scan historical rows without holding the migration's exclusive table lock.
alter table public.notifications validate constraint notifications_type_check;

begin;
set local lock_timeout = '3s';

create table public.daily_login_rewards (
  user_id uuid primary key references public.user_profiles(user_id) on delete cascade,
  shown_on date,
  claimed_on date,
  total integer not null default 0 check(total >= 0),
  streak integer not null default 0 check(streak between 0 and total),
  best integer not null default 0 check(best between streak and total),
  credits integer not null default 0 check(credits >= 0)
);
alter table public.daily_login_rewards enable row level security;
revoke all on public.daily_login_rewards from public, anon, authenticated, service_role;
create trigger economic_maintenance before update of credits on public.daily_login_rewards
  for each statement execute function public.guard_economic_maintenance();

-- The same schedule supplies both the UI and the grant. No client-supplied amounts.
create function public.login_milestones()
returns table(days integer, karas integer, packs integer, title text)
language sql immutable security invoker set search_path = '' as $$
  values (7,100,0,null),(14,200,0,null),(30,500,0,'login_30'),
    (60,750,0,null),(90,1000,2,'login_90'),(180,2000,3,'login_180'),
    (365,5000,5,'login_365'),(730,0,0,'login_730'),(1000,0,0,'login_1000');
$$;
revoke all on function public.login_milestones() from public, anon, authenticated, service_role;
insert into public.player_title_catalog(id) select title from public.login_milestones() where title is not null;

create function public.daily_login_bonus(p_action text, p_day date default null, p_title text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  stamp timestamptz;
  today date;
  resets timestamptz;
  state public.daily_login_rewards%rowtype;
  amounts constant integer[] := array[10,15,20,25,30,50,0];
  milestone record;
  karas integer := 0;
  packs integer := 0;
  first_visit boolean := false;
  granted boolean := false;
  unlocked text;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_action is null or p_action not in ('visit','claim','equip') then raise exception 'INVALID_ACTION'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text,0));
  if exists(select 1 from public.account_deletion_log where user_id=player) then raise exception 'ACCOUNT_DELETED'; end if;
  -- Same lock order as opening a pack. Re-check the day after acquiring the lock.
  perform 1 from public.user_profiles where user_id=player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  select * into state from public.daily_login_rewards where user_id=player for update;
  if not found then
    insert into public.daily_login_rewards(user_id) values(player) returning * into state;
  end if;
  stamp := clock_timestamp();
  select (period_start at time zone 'Europe/Paris')::date,next_reset_at into today,resets
    from public.decision_pack_daily_window(stamp);
  if p_action='visit' and state.shown_on is distinct from today then
    first_visit := state.claimed_on is distinct from today;
    update public.daily_login_rewards set shown_on=today where user_id=player;
  elsif p_action='claim' and p_day=today and state.claimed_on is distinct from today then
    state.streak := case when state.claimed_on=today-1 then state.streak+1 else 1 end;
    state.total := state.total+1;
    select * into milestone from public.login_milestones() where days=state.total;
    karas := amounts[1+(state.total-1)%7] + coalesce(milestone.karas,0);
    packs := case when state.total%7=0 then 1 else 0 end + coalesce(milestone.packs,0);
    unlocked := milestone.title;
    if karas>0 then perform public.credit_karas(player,karas); end if;
    if unlocked is not null then
      insert into public.player_title_unlocks(user_id,title_id) values(player,unlocked) on conflict do nothing;
    end if;
    update public.daily_login_rewards set shown_on=today,claimed_on=today,
      total=state.total,streak=state.streak,best=greatest(best,state.streak),credits=credits+packs
      where user_id=player returning * into state;
    granted := true;
  elsif p_action='equip' then
    if not exists(select 1 from public.login_milestones() where title=p_title and days<=state.total)
      then raise exception 'TITLE_NOT_UNLOCKED'; end if;
    perform public.equip_player_title(p_title);
    perform public.mark_player_titles_seen(array[p_title]);
  end if;
  return jsonb_build_object(
    'day', today, 'serverNow', extract(epoch from stamp)*1000, 'resetAt', extract(epoch from resets)*1000,
    'firstVisit',first_visit,'claimed',coalesce(state.claimed_on=today,false),
    'total',state.total,'streak',case when state.claimed_on>=today-1 then state.streak else 0 end,
    'best',state.best,'weekly',amounts,'granted',granted,'karas',karas,'packs',packs,'title',unlocked,
    'equipped',(select title_id from public.player_equipped_titles where user_id=player),
    'milestones',(select jsonb_agg(m order by m.days) from public.login_milestones() m));
end;
$$;
revoke all on function public.daily_login_bonus(text,date,text) from public, anon, authenticated, service_role;
grant execute on function public.daily_login_bonus(text,date,text) to authenticated;

-- Preserve the pending-choice path and the existing daily, Christmas and maintenance quotas.
-- Spend a login credit only once the daily quota and other credits have been used.
do $migration$
declare patch record; definition text;
begin
  for patch in select * from (values
    ('public.get_decision_pack_status()',
     'public.christmas_decision_pack_balance(player) into bonus;',
     'public.christmas_decision_pack_balance(player)
      + coalesce((select credits from public.daily_login_rewards where user_id=player),0) into bonus;'),
    ('public.open_decision_pack()',
     'pool_sizes bigint[]; bonus integer;', 'pool_sizes bigint[]; bonus integer; login_credit boolean := false;'),
    ('public.open_decision_pack()',
     'if used>=quota and bonus=0 then raise exception ''DECISION_PACK_NOT_READY''; end if;',
     'if used>=quota and bonus=0 then
        update public.daily_login_rewards set credits=credits-1 where user_id=player_id and credits>0;
        if not found then raise exception ''DECISION_PACK_NOT_READY''; end if;
        login_credit:=true;
      end if;'),
    ('public.open_decision_pack()',
     'values(player_id,server_now,bonus>0) returning id into pack_id;',
     'values(player_id,server_now,bonus>0 or login_credit) returning id into pack_id;')
  ) as patches(routine,before_sql,after_sql)
  loop
    definition := replace(pg_get_functiondef(patch.routine::regprocedure),chr(13),'');
    if length(definition)-length(replace(definition,patch.before_sql,''))<>length(patch.before_sql)
      then raise exception 'LOGIN_PACK_DEFINITION_CHANGED: % (%)',patch.routine,patch.before_sql; end if;
    execute replace(definition,patch.before_sql,patch.after_sql);
  end loop;
end;
$migration$;
notify pgrst,'reload schema';
commit;

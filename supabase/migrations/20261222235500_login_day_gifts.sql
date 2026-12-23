begin;
set local lock_timeout = '3s';

-- One absolute day per gift. Quantities are totals including the special day bonus.
create table public.login_day_gifts (
  day integer primary key check (day > 0),
  karas integer not null check (karas between 0 and 100000),
  regular integer not null check (regular between 0 and 100),
  packs integer not null check (packs between 0 and 100),
  featured boolean not null default false,
  title text references public.player_title_catalog(id),
  items text[] not null default '{}',
  check (karas + regular + packs > 0 or cardinality(items)>0 or title is not null)
);
create index login_featured_gifts on public.login_day_gifts(day) where featured;

-- The editor role grants no other admin privileges.
create table public.login_gift_editors (
  user_id uuid primary key references auth.users(id) on delete cascade
);
alter table public.login_gift_editors enable row level security;
alter table public.login_day_gifts enable row level security;
revoke all on public.login_gift_editors, public.login_day_gifts from public,anon,authenticated,service_role;
grant select on public.login_gift_editors, public.login_day_gifts to authenticated;
grant insert(day,karas,regular,packs),update(karas,regular,packs) on public.login_day_gifts to authenticated;
create policy login_editor_self on public.login_gift_editors for select to authenticated using (user_id=auth.uid());
create function public.can_edit_login_gifts() returns boolean
language sql stable security invoker set search_path='' as $$
  select public.is_current_user_admin() or exists
    (select 1 from public.login_gift_editors where user_id=auth.uid());
$$;
revoke all on function public.can_edit_login_gifts() from public,anon;
grant execute on function public.can_edit_login_gifts() to authenticated;
create policy login_gift_read on public.login_day_gifts for select to authenticated using (true);
create policy login_gift_create on public.login_day_gifts for insert to authenticated
  with check ((select public.can_edit_login_gifts()));
create policy login_gift_edit on public.login_day_gifts for update to authenticated
  using ((select public.can_edit_login_gifts())) with check ((select public.can_edit_login_gifts()));

-- Preserve the first 28 gifts and initialize separate, independently editable days.
insert into public.login_day_gifts(day,karas,regular,packs)
select * from public.login_cycle();
insert into public.login_day_gifts(day,karas,regular,packs)
select d,
  case when d=29 then 35 when d%7=0 or d%5=0 then 0
    else (array[15,20,25,30,35,40,50])[1+((d*17+d/3+d/17)%7)] end,
  case when d%50=0 then 5 when d%5=0 then 1+(d/5)%2 else 0 end,
  case when d%7=0 then 1 else 0 end
from generate_series(29,1000) d;
update public.login_day_gifts g
  set karas=case when m.days=365 then 5010 when m.karas>0 then m.karas else g.karas end,
      packs=g.packs+m.packs, regular=case when m.karas>0 then 0 else g.regular end,
      title=m.title, featured=true,
      items=array(select e.item from public.login_exclusives() e where e.days=m.days order by e.slot nulls first)
  from public.login_milestones() m where m.days=g.day;

-- Snapshot the latest receipt. Editing a day never rewrites an existing payout.
alter table public.daily_login_rewards add column last_gift jsonb;
update public.daily_login_rewards r set last_gift=to_jsonb(g) || jsonb_build_object(
    'day',r.total,'karas',c.karas+coalesce(m.karas,0),'regular',c.regular,'packs',c.packs+coalesce(m.packs,0))
from public.login_day_gifts g left join public.login_milestones() m on m.days=g.day
join public.login_cycle() c on c.day=1+(g.day-1)%28 where r.total=g.day;

-- Both preview and grant read the same row. Unscheduled days keep paying indefinitely.
create function public.login_gifts(p_first integer, p_count integer default 15)
returns setof public.login_day_gifts language sql stable security invoker set search_path='' as $$
  select d::integer,coalesce(g.karas,25),coalesce(g.regular,0),coalesce(g.packs,0),
         coalesce(g.featured,false),g.title,coalesce(g.items,'{}'::text[])
  from generate_series(p_first::bigint,least(2147483647::bigint,p_first::bigint+least(p_count,15)-1)) d
  left join public.login_day_gifts g on g.day=d
  where p_first>0 and p_count between 1 and 15 order by d
$$;
revoke all on function public.login_gifts(integer,integer) from public,anon;
grant execute on function public.login_gifts(integer,integer) to authenticated;

create or replace function public.daily_login_bonus(p_action text, p_day date default null, p_title text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  stamp timestamptz;
  today date;
  resets timestamptz;
  state public.daily_login_rewards%rowtype;
  current_day integer;
  daily record;
  slot_name text;
  karas integer := 0;
  packs integer := 0;
  regular integer := 0;
  first_visit boolean := false;
  granted boolean := false;
  unlocked text;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_action is null or p_action not in ('visit','claim','equip','wear','remove') then raise exception 'INVALID_ACTION'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text,0));
  if exists(select 1 from public.account_deletion_log where user_id=player) then raise exception 'ACCOUNT_DELETED'; end if;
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
    select * into strict daily from public.login_gifts(state.total,1);
    karas := daily.karas;
    regular := daily.regular;
    packs := daily.packs;
    unlocked := daily.title;
    if karas>0 then perform public.credit_karas(player,karas); end if;
    if regular>0 then
      update public.user_profiles set bonus_regular_packs=bonus_regular_packs+regular where user_id=player;
    end if;
    if unlocked is not null then
      insert into public.player_title_unlocks(user_id,title_id) values(player,unlocked) on conflict do nothing;
    end if;
    update public.daily_login_rewards set shown_on=today,claimed_on=today,
      last_gift=to_jsonb(daily),total=state.total,streak=state.streak,best=greatest(best,state.streak),credits=credits+packs,
      solstice=case when state.total=365 and solstice is null then nextval('public.legacy_solstice_serial') else solstice end,
      immortal=case when state.total=1000 and immortal is null then nextval('public.legacy_immortal_serial') else immortal end
      where user_id=player returning * into state;
    granted := true;
  elsif p_action='equip' then
    if not exists(select 1 from public.login_day_gifts where title=p_title and day<=state.total)
      then raise exception 'TITLE_NOT_UNLOCKED'; end if;
    perform public.equip_player_title(p_title);
    perform public.mark_player_titles_seen(array[p_title]);
  elsif p_action in ('wear','remove') then
    select slot into slot_name from public.login_exclusives() where item=p_title and days<=state.total;
    if slot_name is null then raise exception 'LEGACY_NOT_UNLOCKED'; end if;
    if p_action='wear' then
      state.worn := array(select item from public.login_exclusives()
        where item=any(state.worn) and slot<>slot_name order by days) || array[p_title];
    else
      state.worn := array_remove(state.worn,p_title);
    end if;
    update public.daily_login_rewards set worn=state.worn where user_id=player;
  end if;
  current_day := state.total + case when state.claimed_on=today then 0 else 1 end;
  return jsonb_build_object(
    'day',today,'serverNow',extract(epoch from stamp)*1000,'resetAt',extract(epoch from resets)*1000,
    'firstVisit',first_visit,'claimed',coalesce(state.claimed_on=today,false),
    'total',state.total,'streak',case when state.claimed_on>=today-1 then state.streak else 0 end,
    'best',state.best,'rewards',(
      select jsonb_agg(case when g.day=state.total and state.last_gift is not null
        then state.last_gift else to_jsonb(g) end order by g.day)
      from public.login_gifts(1+((current_day-1)/15)*15,15) g),
    'granted',granted,'karas',karas,'packs',packs,'regular',regular,'title',unlocked,
    'equipped',(select title_id from public.player_equipped_titles where user_id=player),
    'worn',state.worn,'serials',jsonb_build_object('solstice',state.solstice,'immortal',state.immortal),
    'milestones',(select jsonb_agg((case when g.day=state.total and state.last_gift is not null
        then state.last_gift else to_jsonb(g) end) || jsonb_build_object('days',g.day) order by g.day)
      from public.login_day_gifts g where g.featured));
end;
$$;
drop function public.login_cycle();
notify pgrst,'reload schema';
commit;

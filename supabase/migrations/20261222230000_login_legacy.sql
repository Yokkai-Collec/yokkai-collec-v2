begin;
set local lock_timeout = '3s';

-- Legacy editions are account-bound, outside user_cards, the market and normal binders.
create sequence public.legacy_solstice_serial;
create sequence public.legacy_immortal_serial;
revoke all on sequence public.legacy_solstice_serial, public.legacy_immortal_serial
  from public,anon,authenticated,service_role;
alter table public.daily_login_rewards
  add column worn text[] not null default '{}',
  add column solstice integer unique,
  add column immortal integer unique;

-- Honour accounts already past a threshold when upgrading the local calendar.
update public.daily_login_rewards set solstice=nextval('public.legacy_solstice_serial') where total>=365;
update public.daily_login_rewards set immortal=nextval('public.legacy_immortal_serial') where total>=1000;

create function public.login_cycle() returns table(day integer, karas integer, regular integer, packs integer)
language sql immutable security invoker set search_path='' as $$
  values
    (1,10,0,0),(2,15,0,0),(3,20,0,0),(4,25,0,0),(5,30,0,0),(6,50,0,0),(7,0,0,1),
    (8,15,0,0),(9,20,0,0),(10,0,1,0),(11,25,0,0),(12,30,0,0),(13,40,0,0),(14,0,0,1),
    (15,20,0,0),(16,0,2,0),(17,25,0,0),(18,30,0,0),(19,0,2,0),(20,65,0,0),(21,0,0,1),
    (22,20,0,0),(23,25,0,0),(24,25,0,0),(25,30,0,0),(26,35,0,0),(27,45,0,0),(28,0,5,1);
$$;
create or replace function public.login_milestones()
returns table(days integer, karas integer, packs integer, title text)
language sql immutable security invoker set search_path='' as $$
  values (7,100,0,null),(14,200,0,null),(30,500,0,'login_30'),(60,750,0,null),
    (90,1000,2,'login_90'),(120,0,0,null),(180,2000,3,'login_180'),(250,0,0,null),
    (365,5000,5,'login_365'),(500,0,0,null),(730,0,0,'login_730'),(1000,0,0,'login_1000');
$$;
create function public.login_exclusives() returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values (30,'bronze','avatar'),(60,'eclipse','back'),(90,'comet','animation'),
    (120,'prism','filter'),(180,'diamond','avatar'),(250,'nebula','banner'),
    (365,'solstice',null),(365,'gilded','name'),(500,'supernova','opening'),
    (730,'celestial','theme'),(1000,'immortal',null),(1000,'regalia','frame');
$$;
revoke all on function public.login_cycle(),public.login_exclusives() from public,anon,authenticated,service_role;

-- Extend the public appearance projection without exposing private dates, balances or streaks.
do $legacy$
declare source text; anchor constant text := '|| loyalty.info';
begin
  source:=pg_get_functiondef('public.billing_profile_cosmetics(uuid)'::regprocedure);
  if strpos(source,anchor)=0 then raise exception 'LEGACY_COSMETICS_DEFINITION_CHANGED'; end if;
  execute replace(source,anchor,anchor || $patch$
    || coalesce((select jsonb_build_object('legacy',r.worn)
      from public.daily_login_rewards r where r.user_id=p_user and cardinality(r.worn)>0),'{}'::jsonb)
  $patch$);
end
$legacy$;

create or replace function public.daily_login_bonus(p_action text, p_day date default null, p_title text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  stamp timestamptz;
  today date;
  resets timestamptz;
  state public.daily_login_rewards%rowtype;
  milestone record;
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
    select * into strict daily from public.login_cycle() c where c.day=1+(state.total-1)%28;
    select * into milestone from public.login_milestones() where days=state.total;
    karas := daily.karas + coalesce(milestone.karas,0);
    regular := daily.regular;
    packs := daily.packs + coalesce(milestone.packs,0);
    unlocked := milestone.title;
    if karas>0 then perform public.credit_karas(player,karas); end if;
    if regular>0 then
      update public.user_profiles set bonus_regular_packs=bonus_regular_packs+regular where user_id=player;
    end if;
    if unlocked is not null then
      insert into public.player_title_unlocks(user_id,title_id) values(player,unlocked) on conflict do nothing;
    end if;
    update public.daily_login_rewards set shown_on=today,claimed_on=today,
      total=state.total,streak=state.streak,best=greatest(best,state.streak),credits=credits+packs,
      solstice=case when state.total=365 and solstice is null then nextval('public.legacy_solstice_serial') else solstice end,
      immortal=case when state.total=1000 and immortal is null then nextval('public.legacy_immortal_serial') else immortal end
      where user_id=player returning * into state;
    granted := true;
  elsif p_action='equip' then
    if not exists(select 1 from public.login_milestones() where title=p_title and days<=state.total)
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
  return jsonb_build_object(
    'day',today,'serverNow',extract(epoch from stamp)*1000,'resetAt',extract(epoch from resets)*1000,
    'firstVisit',first_visit,'claimed',coalesce(state.claimed_on=today,false),
    'total',state.total,'streak',case when state.claimed_on>=today-1 then state.streak else 0 end,
    'best',state.best,'cycle',(select jsonb_agg(c order by c.day) from public.login_cycle() c),
    'granted',granted,'karas',karas,'packs',packs,'regular',regular,'title',unlocked,
    'equipped',(select title_id from public.player_equipped_titles where user_id=player),
    'worn',state.worn,'serials',jsonb_build_object('solstice',state.solstice,'immortal',state.immortal),
    'milestones',(select jsonb_agg(to_jsonb(m) || jsonb_build_object('items',array(
      select item from public.login_exclusives() e where e.days=m.days order by e.slot nulls first
    )) order by m.days) from public.login_milestones() m));
end;
$$;
notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout = '3s';

-- Park the existing post-year entries without destroying them or changing player data.
alter policy login_gift_read on public.login_day_gifts using (day between 1 and 365);
alter policy login_gift_edit on public.login_day_gifts
  using (day between 1 and 365 and (select public.can_edit_login_gifts()))
  with check (day between 1 and 365 and (select public.can_edit_login_gifts()));
revoke insert(day,karas,regular,packs) on public.login_day_gifts from authenticated;
drop policy login_gift_create on public.login_day_gifts;

-- Keep the introductory 29 days. Increase ordinary Karas and pack quantities
-- in stages. Every seventh day pays a Decision Pack, with a larger bundle every 28.
with plan as (
  select day, (day-1)/90 as tier,
    case when day%28=0 then 5
         when day%7=2 then 1 + (day>=90)::int
         when day%14=12 then 1 + (day>=180)::int
         else 0 end as regular,
    (day%7=0)::int as packs
  from public.login_day_gifts where day between 30 and 364
)
update public.login_day_gifts g set
  karas=case when p.regular+p.packs>0 then 0
         else (array[20,25,30,35,40,50])[p.day%7] + least(3,p.tier)*5 end,
  regular=p.regular,packs=p.packs
from plan p where g.day=p.day;

-- These are complete amounts, not additions to the ordinary gift.
update public.login_day_gifts g set
  karas=m.karas,regular=m.regular,packs=m.packs,featured=true
from (values
 (30,500,0,0), (60,750,2,0), (90,1000,3,2),
 (120,1250,3,1), (150,1500,4,1), (180,2000,5,3),
 (210,2100,5,2), (240,2400,6,2), (250,2500,6,2),
 (270,2700,7,3), (300,3000,8,3), (330,3300,9,3),
 (360,3600,10,4), (365,5000,10,5)
) m(day,karas,regular,packs) where g.day=m.day;

create or replace function public.login_gifts(p_first integer, p_count integer default 15)
returns setof public.login_day_gifts language sql stable security invoker set search_path='' as $$
  select g.* from public.login_day_gifts g
  where p_first between 1 and 365 and p_count between 1 and 365
    and g.day between p_first and least(365,p_first::bigint+p_count-1)
  order by g.day
$$;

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
  if p_action='visit' and state.total<365 and state.shown_on is distinct from today then
    first_visit := state.claimed_on is distinct from today;
    update public.daily_login_rewards set shown_on=today where user_id=player;
  elsif p_action='claim' and state.total<365 and p_day=today and state.claimed_on is distinct from today then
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
      solstice=case when state.total=365 and solstice is null then nextval('public.legacy_solstice_serial') else solstice end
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
  current_day := least(state.total,365) + case when state.total>=365 or state.claimed_on=today then 0 else 1 end;
  return jsonb_build_object(
    'day',today,'serverNow',extract(epoch from stamp)*1000,'resetAt',extract(epoch from resets)*1000,
    'firstVisit',first_visit,'complete',state.total>=365,'claimed',state.total>=365 or coalesce(state.claimed_on=today,false),
    'total',least(state.total,365),'streak',case when state.claimed_on>=today-1 then state.streak else 0 end,
    'best',state.best,'rewards',(
      select jsonb_agg(case when g.day=state.total and state.last_gift is not null
        then state.last_gift else to_jsonb(g) end order by g.day)
      from public.login_gifts(1+((current_day-1)/15)*15,15) g),
    'granted',granted,'karas',karas,'packs',packs,'regular',regular,'title',unlocked,
    'equipped',(select title_id from public.player_equipped_titles where user_id=player),
    'worn',state.worn,'serials',jsonb_build_object('solstice',state.solstice,'immortal',state.immortal),
    'milestones',(select jsonb_agg((case when g.day=state.total and state.last_gift is not null
        then state.last_gift else to_jsonb(g) end) || jsonb_build_object('days',g.day) order by g.day)
      from public.login_day_gifts g where g.featured and g.day<=365));
end;
$$;

notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout = '3s';

-- Card backs share the inventory and active selection used by pack openings.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (10,'ink30','avatar'),(20,'light30','avatar'),(30,'steel30','avatar'),
    (60,'eclipse','back'),(75,'ink180','avatar'),(90,'comet','animation'),
    (120,'prism','filter'),(135,'light180','avatar'),(150,'blood_moon','back'),(180,'steel180','avatar'),
    (225,'ink365','avatar'),(250,'nebula','banner'),(270,'hunter_license','back'),(300,'light365','avatar'),
    (365,'steel365','avatar'),(365,'solstice',null),(365,'gilded','name'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

-- Offers require a positive catalogue price. These rewards are never for sale.
insert into public.card_cosmetic_offers(id, kind, price, for_sale)
select item, 'back', 1, false from public.login_exclusives() where slot='back';

update public.login_day_gifts g
set featured=true, items=array_prepend(e.item, array_remove(g.items,e.item))
from public.login_exclusives() e where e.slot='back' and g.day=e.days;

update public.daily_login_rewards r
set last_gift = r.last_gift || jsonb_build_object('items',g.items,'featured',true)
from public.login_day_gifts g join public.login_exclusives() e on g.day=e.days and e.slot='back'
where r.total=g.day and r.last_gift->>'day'=g.day::text;

-- Backfill cosmetics only. Preserve an existing shop selection, otherwise
-- carry over the previously equipped day-60 design.
insert into public.card_cosmetic_purchases(user_id, cosmetic_id, price_paid, quantity)
select r.user_id, e.item, 0, 1
from public.daily_login_rewards r join public.login_exclusives() e on e.days<=r.total
where e.slot='back'
on conflict (user_id,cosmetic_id) do nothing;

insert into public.invocation_card_backs(user_id,cosmetic_id)
select user_id,'eclipse' from public.daily_login_rewards
where total>=60 and 'eclipse'=any(worn)
on conflict (user_id) do nothing;
update public.daily_login_rewards set worn=array_remove(worn,'eclipse') where 'eclipse'=any(worn);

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
    insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid,quantity)
      select player,item,0,1 from public.login_exclusives()
      where days=state.total and slot='back'
      on conflict (user_id,cosmetic_id) do nothing;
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
    if slot_name='back' then
      if p_action='wear' then
        perform public.set_my_invocation_card_back(p_title);
      else
        delete from public.invocation_card_backs where user_id=player and cosmetic_id=p_title;
      end if;
    elsif p_action='wear' then
      state.worn := array(select item from public.login_exclusives()
        where item=any(state.worn) and slot<>slot_name order by days) || array[p_title];
    else
      state.worn := array_remove(state.worn,p_title);
    end if;
    if slot_name<>'back' then
      update public.daily_login_rewards set worn=state.worn where user_id=player;
    end if;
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
    'worn',state.worn || array(
      select b.cosmetic_id from public.invocation_card_backs b
      join public.login_exclusives() e on e.item=b.cosmetic_id and e.slot='back'
      where b.user_id=player
    ),'serials',jsonb_build_object('solstice',state.solstice,'immortal',state.immortal),
    'milestones',(select jsonb_agg((case when g.day=state.total and state.last_gift is not null
        then state.last_gift else to_jsonb(g) end) || jsonb_build_object('days',g.day) order by g.day)
      from public.login_day_gifts g where g.featured and g.day<=365));
end;
$$;

notify pgrst,'reload schema';
commit;

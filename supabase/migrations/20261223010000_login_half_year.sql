begin;
set local lock_timeout = '3s';

-- gold_available continues to represent the original day-365 entitlement.
alter table public.daily_login_rewards
  add column gold_180_available boolean not null default false;

do $upgrade$
declare
  player uuid;
begin
  update public.login_day_gifts
  set karas=2500, regular=10, packs=4, items=array_prepend('gold_pack',items)
  where day=180 and (karas,regular,packs)=(2000,0,2)
    and title='login_180' and featured and items=array['steel180'];
  if not found then
    raise exception 'Unexpected custom day 180 login gift';
  end if;

  -- Credit just the difference for players who already received the old gift.
  -- Leave other receipts and any claimed or opened day-365 pack untouched.
  for player in
    update public.daily_login_rewards r
    set gold_180_available=true, credits=credits+2,
        last_gift=case when total=180 and last_gift->>'day'='180'
                       then to_jsonb(g) else last_gift end
    from public.login_day_gifts g
    where g.day=180 and r.total>=180
    returning r.user_id
  loop
    perform public.credit_karas(player,500);
    update public.user_profiles set bonus_regular_packs=bonus_regular_packs+10
    where user_id=player;
  end loop;
end
$upgrade$;

-- Keep the existing claim and opening transactions, locks and guaranteed LR draw.
-- Spend the older login pack first, then the year pack, then Advent.
do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.login_exclusives()',
     $old$(180,'steel180','avatar')$old$,
     $new$(180,'gold_pack',null),(180,'steel180','avatar')$new$),
    ('public.daily_login_bonus(text,date,text)',
     $old$gold_available=state.total=365 or state.gold_available$old$,
     $new$gold_180_available=state.total=180 or state.gold_180_available,
      gold_available=state.total=365 or state.gold_available$new$),
    ('public.daily_login_bonus(text,date,text)',
     $old$'goldAvailable',state.gold_available$old$,
     $new$'goldAvailable',state.gold_180_available or state.gold_available,
    'goldDays',array_remove(array[case when state.gold_180_available then 180 end,
                                  case when state.gold_available then 365 end],null)$new$),
    ('public.get_regular_pack_status()',
     $old$select r.gold_available::integer from public.daily_login_rewards$old$,
     $new$select r.gold_180_available::integer + r.gold_available::integer from public.daily_login_rewards$new$),
    ('public.open_regular_pack_for_kind(boolean,integer)',
     $old$update public.daily_login_rewards set gold_available=false
    where user_id=player_id and gold_available;$old$,
     $new$update public.daily_login_rewards
    set gold_180_available=false, gold_available=gold_180_available and gold_available
    where user_id=player_id and (gold_180_available or gold_available);$new$)
  ) as patches(signature,before_sql,after_sql)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition,patch.before_sql)=0 then
      raise exception 'Missing half-year integration point in %',patch.signature;
    end if;
    execute replace(definition,patch.before_sql,patch.after_sql);
  end loop;
end
$patch$;

notify pgrst,'reload schema';
commit;

begin;
set local lock_timeout = '3s';

-- A claim must use the same calendar as the catch-up calculation.
lock table public.daily_login_rewards, public.login_day_gifts in share row exclusive mode;

create temporary table login_previous on commit drop as
select day, karas, regular, packs from public.login_day_gifts where day between 1 and 365;

-- Fail on an unexpected starting schedule instead of applying the top-up twice.
do $$
begin
  if not exists (
    select 1 from login_previous
    having count(*)=365 and sum(karas)=51450 and sum(regular)=540 and sum(packs)=37
  ) then
    raise exception 'Unexpected login gift balance before redistribution';
  end if;
end
$$;

-- The welcome pack replaces day 364. Day 210 keeps its weekly packs.
-- The two Gold Pack milestones and all cosmetic/title assignments stay intact.
with milestones(day, karas, packs) as (
  values (1,175,0), (30,1000,1), (60,1100,2), (90,1200,2),
         (120,1300,2), (150,1400,3), (210,1700,3), (240,1900,3),
         (250,1000,0), (270,2100,3), (300,2300,4), (330,2600,4)
), schedule as (
  select p.day, least(3,(p.day-1)/90) as tier, m.karas, coalesce(m.packs,0) as packs
  from login_previous p left join milestones m using(day)
  where p.day not in (180,365)
)
update public.login_day_gifts g
set karas=coalesce(s.karas,case when s.day%7=0 then 150+50*s.tier
                             else (array[15,25,30,35,40,65])[s.day%7]+10*s.tier end),
    regular=case when s.day=1 or (s.day%7=0 and s.day<=357) then 10 else 0 end,
    packs=s.packs,
    featured=case when s.day=345 then false else g.featured end
from schedule s where g.day=s.day;

-- Compare cumulative earnings, not the current wallet (packs may be spent).
-- Keep receipts, unlocks and existing balances when the previous schedule paid more.
with differences as (
  select g.day,
    greatest(0,sum(g.karas-p.karas) over progress)::integer as karas,
    greatest(0,sum(g.regular-p.regular) over progress)::integer as regular,
    greatest(0,sum(g.packs-p.packs) over progress)::integer as packs
  from public.login_day_gifts g join login_previous p using(day)
  window progress as (order by g.day)
), topups as (
  select r.user_id,d.karas,d.regular,d.packs
  from public.daily_login_rewards r join differences d on d.day=least(365,r.total)
), decision_credits as (
  update public.daily_login_rewards r set credits=r.credits+t.packs
  from topups t where r.user_id=t.user_id and t.packs>0
)
update public.user_profiles u
set karas_balance=u.karas_balance+t.karas,
    bonus_regular_packs=u.bonus_regular_packs+t.regular
from topups t where u.user_id=t.user_id and (t.karas>0 or t.regular>0);

commit;

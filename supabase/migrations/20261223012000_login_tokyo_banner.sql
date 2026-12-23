begin;
set local lock_timeout = '3s';
lock table public.daily_login_rewards, public.login_day_gifts in share row exclusive mode;

-- Wearing a banner is gated by total claims, so existing players at day 45
-- or later also qualify without changing their current profile or balances.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (10,'ink30','avatar'),(20,'light30','avatar'),(30,'steel30','avatar'),
    (45,'tokyo_rain','banner'),
    (60,'eclipse','back'),(75,'ink180','avatar'),(90,'comet','animation'),
    (120,'prism','filter'),(135,'light180','avatar'),(150,'blood_moon','back'),
    (180,'gold_pack',null),(180,'steel180','avatar'),(200,'ink_sun','banner'),(225,'ink365','avatar'),
    (250,'nebula','banner'),(270,'hunter_license','back'),(300,'light365','avatar'),
    (365,'steel365','avatar'),(365,'gold_pack',null),(365,'gilded','name'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

-- Day 330 stays featured for its Decision Packs.
update public.login_day_gifts
set items=array_remove(items,'tokyo_rain')
where day=330;

update public.login_day_gifts
set items=array_prepend('tokyo_rain',array_remove(items,'tokyo_rain')), featured=true
where day=45;

update public.daily_login_rewards r
set last_gift=r.last_gift || jsonb_build_object('items',g.items,'featured',g.featured)
from public.login_day_gifts g
where g.day in (45,330) and r.total=g.day and r.last_gift->>'day'=g.day::text;

commit;

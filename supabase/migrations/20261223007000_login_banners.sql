begin;
set local lock_timeout = '3s';

-- All three designs share the existing profile banner slot. Keep nebula for
-- players who already selected the day-250 reward.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (10,'ink30','avatar'),(20,'light30','avatar'),(30,'steel30','avatar'),
    (60,'eclipse','back'),(75,'ink180','avatar'),(90,'comet','animation'),
    (120,'prism','filter'),(135,'light180','avatar'),(150,'blood_moon','back'),
    (180,'steel180','avatar'),(200,'ink_sun','banner'),(225,'ink365','avatar'),
    (250,'nebula','banner'),(270,'hunter_license','back'),(300,'light365','avatar'),
    (330,'tokyo_rain','banner'),
    (365,'steel365','avatar'),(365,'solstice',null),(365,'gilded','name'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

update public.login_day_gifts g
set featured=true, items=array_prepend(e.item, array_remove(g.items,e.item))
from public.login_exclusives() e where e.slot='banner' and g.day=e.days;

update public.daily_login_rewards r
set last_gift = r.last_gift || jsonb_build_object('items',g.items,'featured',true)
from public.login_day_gifts g join public.login_exclusives() e on g.day=e.days and e.slot='banner'
where r.total=g.day and r.last_gift->>'day'=g.day::text;

notify pgrst,'reload schema';
commit;

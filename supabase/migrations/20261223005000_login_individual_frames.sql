begin;
set local lock_timeout = '3s';

-- The original ids still select the same artwork. Only the required total
-- changes, never upwards, so an existing owner keeps every unlocked style.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (10,'ink30','avatar'),(20,'light30','avatar'),(30,'steel30','avatar'),
    (60,'eclipse','back'),(75,'ink180','avatar'),(90,'comet','animation'),
    (120,'prism','filter'),(135,'light180','avatar'),(180,'steel180','avatar'),
    (225,'ink365','avatar'),(250,'nebula','banner'),(300,'light365','avatar'),
    (365,'steel365','avatar'),(365,'solstice',null),(365,'gilded','name'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

-- Keep the calendar and the server-side wear check on the same schedule.
update public.login_day_gifts g
set featured=true, items=array[f.item] || array(
  select id from unnest(g.items) as old(id)
  where id not in ('frame30','frame180','frame365','bronze','diamond',f.item)
)
from public.login_exclusives() f
where f.slot='avatar' and f.item not in ('bronze','diamond') and g.day=f.days;

-- The current day's receipt overrides the calendar in daily_login_bonus.
-- Refresh only its cosmetic list and preview flag, never paid amounts.
update public.daily_login_rewards r
set last_gift = r.last_gift || jsonb_build_object('items',g.items,'featured',true)
from public.login_day_gifts g
where r.total=g.day and r.last_gift->>'day'=g.day::text
  and exists (select 1 from public.login_exclusives() f
    where f.slot='avatar' and f.item=g.items[1]);

commit;

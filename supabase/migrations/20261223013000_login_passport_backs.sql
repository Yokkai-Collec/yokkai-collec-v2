begin;
set local lock_timeout = '3s';
lock table public.daily_login_rewards, public.login_day_gifts in share row exclusive mode;

-- The Hogwarts Express ticket reuses the day-60 key, including equipped copies.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (10,'ink30','avatar'),(20,'light30','avatar'),(30,'steel30','avatar'),
    (45,'tokyo_rain','banner'),
    (60,'eclipse','back'),(75,'ink180','avatar'),(90,'comet','animation'),
    (105,'capsule_corp','back'),
    (120,'prism','filter'),(135,'light180','avatar'),(150,'blood_moon','back'),
    (180,'gold_pack',null),(180,'steel180','avatar'),(200,'ink_sun','banner'),(225,'ink365','avatar'),
    (250,'nebula','banner'),(270,'hunter_license','back'),(300,'light365','avatar'),
    (315,'survey_corps','back'),
    (365,'steel365','avatar'),(365,'gold_pack',null),(365,'gilded','name'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

insert into public.card_cosmetic_offers(id, kind, price, for_sale)
values ('capsule_corp','back',1,false),('survey_corps','back',1,false);

update public.login_day_gifts g
set featured=true, items=array_prepend(e.item,array_remove(g.items,e.item))
from public.login_exclusives() e
where g.day=e.days and e.item in ('capsule_corp','survey_corps');

update public.daily_login_rewards r
set last_gift=r.last_gift || jsonb_build_object('items',g.items,'featured',true)
from public.login_day_gifts g
where g.day in (105,315) and r.total=g.day and r.last_gift->>'day'=g.day::text;

-- Grant only the new backs to players already past their milestones.
insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid,quantity)
select r.user_id,e.item,0,1
from public.daily_login_rewards r join public.login_exclusives() e on r.total>=e.days
where e.item in ('capsule_corp','survey_corps')
on conflict (user_id,cosmetic_id) do nothing;

commit;

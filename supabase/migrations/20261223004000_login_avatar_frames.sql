begin;
set local lock_timeout = '3s';

-- The calendar shows one choice per milestone. Only individual styles can be
-- worn. All nine use the existing exclusive avatar slot and claim counter.
create or replace function public.login_exclusives()
returns table(days integer, item text, slot text)
language sql immutable security invoker set search_path='' as $$
  values
    (30,'ink30','avatar'),(30,'light30','avatar'),(30,'steel30','avatar'),
    (60,'eclipse','back'),(90,'comet','animation'),(120,'prism','filter'),
    (180,'ink180','avatar'),(180,'light180','avatar'),(180,'steel180','avatar'),
    (250,'nebula','banner'),
    (365,'solstice',null),(365,'gilded','name'),
    (365,'ink365','avatar'),(365,'light365','avatar'),(365,'steel365','avatar'),
    (500,'supernova','opening'),(730,'celestial','theme'),
    (1000,'immortal',null),(1000,'regalia','frame'),
    -- Keep previously equipped frames removable on older accounts.
    (30,'bronze','avatar'),(180,'diamond','avatar');
$$;

update public.login_day_gifts set items = array['frame30'] where day = 30;
update public.login_day_gifts set items = array['frame180'] where day = 180;
update public.login_day_gifts set items = array_append(items,'frame365')
where day = 365 and not ('frame365' = any(items));

commit;

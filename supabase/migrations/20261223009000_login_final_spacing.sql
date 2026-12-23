begin;
set local lock_timeout = '3s';

-- Swap the standard day and the last Decision bundle, leaving the other
-- milestones and the weekly Regular Pack schedule intact.
do $$
declare
  player uuid;
begin
  -- Preserve any custom gifts set in the editor.
  if (select count(*) from public.login_day_gifts
      where (day,karas,regular,packs,featured) in
        ((345,40,0,0,false),(360,3600,0,4,true))
      and title is null and cardinality(items)=0) <> 2 then
    raise exception 'Unexpected login gifts at days 345/360';
  end if;

  update public.login_day_gifts set
    karas = case day when 345 then 3600 else 40 end,
    packs = case day when 345 then 4 else 0 end,
    featured = day=345
  where day in (345,360);

  -- Players in the gap have already claimed 40 Karas on day 345.
  -- Keep their receipt and credit only the missing difference once.
  for player in
    update public.daily_login_rewards
    set credits=credits+4
    where total between 345 and 359
    returning user_id
  loop
    perform public.credit_karas(player,3560);
  end loop;
end
$$;
commit;

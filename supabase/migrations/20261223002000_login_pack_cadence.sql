begin;
set local lock_timeout = '3s';

-- Use cumulative login days. Keep existing Karas and fill former pack-only days.
-- Both bonuses apply on day 210. Leave receipts and exclusive unlocks untouched.
update public.login_day_gifts
set karas = case
      when karas > 0 then karas
      when day % 7 = 0 then 100 + 25 * least(3, (day - 1) / 90)
      else (array[20,25,30,35,40,50])[day % 7] + 5 * least(3, (day - 1) / 90)
    end,
    regular = case when day % 7 = 0 then 10 else 0 end,
    packs = case when day % 30 = 0 then 1 else 0 end
where day between 1 and 365;

commit;

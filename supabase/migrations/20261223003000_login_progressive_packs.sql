begin;
set local lock_timeout = '3s';

-- Each group of three 30-day milestones adds one Decision Pack.
-- Leave the weekly Regular Packs (including day 210) and all receipts intact.
update public.login_day_gifts
set packs = 1 + (day - 1) / 90
where day between 30 and 360 and day % 30 = 0;

update public.login_day_gifts
set regular = 10, packs = 5
where day = 365;

commit;

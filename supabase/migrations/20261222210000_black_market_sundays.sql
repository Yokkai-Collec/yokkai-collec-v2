begin;
set local lock_timeout = '5s';

-- Preserve the timestamps of editions preceding the Sunday calendar.
alter table public.black_market_editions
  alter column starts_at set expression as
    ((opening_day + case when opening_day >= date '2026-12-27' then time '10:00' else time '12:00' end) at time zone 'Europe/Paris'),
  alter column ends_at set expression as
    ((opening_day + case when opening_day >= date '2026-12-27' then interval '22 hours' else interval '24 hours' end) at time zone 'Europe/Paris');

alter table public.auctions drop constraint black_market_edition_terms;
alter table public.auctions add constraint black_market_edition_terms check (
  black_market_day is null or (
    is_black_market and duration_minutes = 720
    and ends_at >= ((black_market_day + case when black_market_day >= date '2026-12-27'
      then interval '22 hours' else interval '24 hours' end) at time zone 'Europe/Paris')
    and card_snapshot is not null and coalesce(card_snapshot->>'rarity','') in ('LR','SSR')
  )
);

create function public.black_market_next_sunday(stamp timestamptz)
returns date language sql stable strict set search_path='' as $$
  with local_time as (select stamp at time zone 'Europe/Paris' as t)
  select greatest(date '2026-12-27', date_trunc('week', t)::date + 6 +
    case when extract(isodow from t)=7 and t::time >= time '10:00' then 7 else 0 end)
  from local_time;
$$;
revoke all on function public.black_market_next_sunday(timestamptz) from public,anon,authenticated,service_role;

-- Saving from the admin panel replaces the edition and resets this flag.
alter table public.black_market_editions
  add column automatic_selection boolean not null default false;

-- Keep the existing admin permissions, stock locks, custom prices and audit.
do $patch$
declare src text;
begin
  src := pg_get_functiondef('public.admin_schedule_black_market_edition(date,uuid[],integer[])'::regprocedure);
  src := replace(src, $q$p_day + time '12:00'$q$, $q$p_day + time '10:00'$q$);
  src := replace(src, '((p_day + 1)::timestamp)', $q$(p_day + time '22:00')$q$);
  src := replace(src, 'if p_day is null or not isfinite(p_day)', $q$if p_day is null or not isfinite(p_day)
    or p_day < date '2026-12-27' or extract(isodow from p_day) <> 7$q$);
  if src not like '%10:00%' or src not like '%22:00%' or src not like '%isodow%' then raise exception 'SUNDAY_ADMIN_PATCH'; end if;
  execute src;
  src := pg_get_functiondef('public.admin_get_black_market_stock()'::regprocedure);
  src := replace(src, $q$local_stamp::date + case when local_stamp::time >= time '12:00' then 1 else 0 end$q$,
    'public.black_market_next_sunday(stamp)');
  src := replace(src, $q$'scheduledDay', future.opening_day$q$,
    $q$'scheduledDay', future.opening_day, 'automaticSelection', coalesce(future.automatic_selection,false)$q$);
  if src not like '%black_market_next_sunday%' or src not like '%automaticSelection%' then raise exception 'SUNDAY_STOCK_PATCH'; end if;
  execute src;

  -- Never send the catalogue of lots before the 48-hour window.
  src := pg_get_functiondef('public.get_black_market_event()'::regprocedure);
  src := replace(src,'if edition.starts_at > stamp then', $q$if edition.starts_at > stamp + interval '48 hours' then
    return timing || jsonb_build_object('auctions',active_auctions,'upcomingCards',upcoming_cards);
  elsif edition.starts_at > stamp then$q$);
  src := replace(src, $q$else '{}'::jsonb end order by d.nom$q$,
    $q$when copy.is_shiny or copy.is_evolved then jsonb_build_object('shiny',copy.is_shiny,'isEvolved',copy.is_evolved)
      else '{}'::jsonb end order by d.nom$q$);
  if src not like '%48 hours%' or src not like '%when copy.is_shiny%' then raise exception 'SUNDAY_PREVIEW_PATCH'; end if;
  execute src;
end $patch$;

-- Reserve ten distinct LR and ten distinct SSR when the preview opens.
create function public.prepare_black_market_sunday()
returns void language plpgsql set search_path='' as $$
declare
  stamp timestamptz := statement_timestamp();
  target date := public.black_market_next_sunday(stamp);
  opening timestamptz := (target + time '10:00') at time zone 'Europe/Paris';
  closing timestamptz;
  tier public.card_rarity;
  missing integer;
begin
  -- Use elapsed hours across DST. A missed run can catch up until opening.
  if stamp < opening - interval '48 hours' or stamp >= opening then return; end if;
  -- The admin save takes this same lock before replacing its selection.
  perform 1 from public.black_market_config where singleton and enabled for update;
  -- Unsettled lots remain excluded by the per-copy check below.
  if not found or exists(select from public.black_market_editions where starts_at<=stamp and ends_at>stamp)
    or (select count(*) from public.auctions where black_market_day=target)>=20
    then return; end if;
  insert into public.black_market_editions(opening_day,automatic_selection) values (target,true)
    on conflict do nothing;
  -- Retry only our own incomplete draws, never a saved admin selection.
  select ends_at into closing from public.black_market_editions
    where opening_day=target and automatic_selection and starts_at>clock_timestamp();
  if closing is null then return; end if;
  foreach tier in array array['LR','SSR']::public.card_rarity[] loop
    select 10-count(*) into missing from public.auctions
      where black_market_day=target and card_snapshot->>'rarity'=tier::text;
    continue when missing<=0;
    with choices as (
      select distinct on (s.card_id) s.card_instance_id, s.card_id
      from public.black_market_stock s
      where s.card_id is not null and s.rarity=tier
        and not exists(select from public.auctions a where a.black_market_stock_id=s.card_instance_id and a.status='active')
        and not exists(select from public.auctions a join public.black_market_stock reserved
          on reserved.card_instance_id=a.black_market_stock_id
          where a.black_market_day=target and reserved.card_id=s.card_id)
        and not exists(select from public.anticheat_trade_card_holds h where h.card_id=s.card_instance_id)
      order by s.card_id, s.is_shiny desc, s.card_instance_id
    ), picked as (
      select s.*, public.black_market_bid_increment(s.rarity::text) as price
      from choices c join public.black_market_stock s using(card_instance_id,card_id)
      order by md5(c.card_id::text || target::text) limit missing for update of s
    )
    insert into public.auctions(black_market_stock_id,starting_price,current_price,duration_minutes,
      ends_at,is_black_market,card_snapshot,black_market_day)
    select card_instance_id,price,price,720,closing,true,
      public.black_market_card_snapshot(card_instance_id,card_id,rarity,is_shiny,is_evolved),target
    from picked;
  end loop;
end $$;
revoke all on function public.prepare_black_market_sunday() from public,anon,authenticated,service_role;
select cron.schedule('black-market-sundays','*/10 * * * *','select public.prepare_black_market_sunday();');
select public.prepare_black_market_sunday();
commit;

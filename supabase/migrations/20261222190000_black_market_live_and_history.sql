-- Notify a watcher only once per lot, even if several extensions cross the threshold.
do $$
declare
  previous text;
  fn regprocedure;
  definition text;
begin
  select pg_get_expr(conbin,conrelid) into strict previous from pg_constraint
    where conrelid='public.notifications'::regclass and conname='notifications_type_check';
  alter table public.notifications drop constraint notifications_type_check;
  execute format('alter table public.notifications add constraint notifications_type_check check (type = %L or (%s))',
    'black_market_ending', previous);

  foreach fn in array array['public.list_notifications(integer)'::regprocedure,
    'public.get_push_notification(uuid,timestamptz)'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    if strpos(definition,'''black_market_card_open''')=0 then raise exception 'Missing auction join for %',fn; end if;
    execute replace(definition,'''black_market_card_open''','''black_market_card_open'',''black_market_ending''');
  end loop;
end $$;

create function public.notify_ending_black_market_lots(p_at timestamptz, p_lot uuid)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.notifications(user_id, type, reference_id)
  select w.user_id, 'black_market_ending', a.id
  from public.auctions a
  join public.black_market_editions e on e.opening_day = a.black_market_day
  join public.auction_watchers w on w.auction_id = a.id
  join auth.users u on u.id = w.user_id
  where a.is_black_market and a.status = 'active' and e.starts_at <= p_at
    and a.ends_at > p_at and a.ends_at <= p_at + interval '3 minutes'
    and (p_lot is null or a.id = p_lot)
    and coalesce(u.banned_until, '-infinity'::timestamptz) <= p_at
  on conflict (user_id,type,reference_id) do nothing;
end $$;
revoke all on function public.notify_ending_black_market_lots(timestamptz,uuid) from public, anon, authenticated, service_role;

do $$
declare
  definition text;
  anchor text;
begin
  -- Keep the existing minute job. Also cover bids that push the deadline
  -- back beyond three minutes between two ticks of the job.
  definition := pg_get_functiondef('public.send_black_market_reminders()'::regprocedure);
  anchor := 'with lots as materialized (';
  if strpos(definition,anchor)=0 then raise exception 'Unexpected reminder worker'; end if;
  execute replace(definition,anchor,
    'perform public.notify_ending_black_market_lots(statement_timestamp(),null);' || chr(10) || '  ' || anchor);

  -- The auction is already locked FOR UPDATE. Keep normal auctions and all
  -- existing price, balance and anti-sniping calculations unchanged.
  definition := pg_get_functiondef('public.place_bid(uuid,integer)'::regprocedure);
  anchor := 'if old_buyer=player_id then balance:=public.debit_karas';
  if strpos(definition,anchor)=0 then raise exception 'Unexpected bid worker'; end if;
  execute replace(definition,anchor,$guard$if sale.is_black_market and old_buyer=player_id then
    raise exception 'BLACK_MARKET_ALREADY_LEADING' using errcode='P0001';
  end if;
  if late_black_market_bid then
    perform public.notify_ending_black_market_lots(bid_at,p_auction_id);
  end if;
  $guard$ || anchor);
end $$;

-- Only settled editions. The archive is fetched on demand, independently of live polling.
create function public.get_black_market_history(p_before date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  results jsonb;
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  with closed as materialized (
    select e.opening_day
    from public.black_market_editions e
    where e.ends_at <= statement_timestamp()
      and not exists (select 1 from public.auctions a
        where a.black_market_day=e.opening_day and a.status='active')
  ), page as (
    select opening_day from closed where p_before is null or opening_day < p_before
    order by opening_day desc limit 10
  ), records as (
    select distinct on (a.black_market_day) a.black_market_day, a.id, a.current_price,
      a.card_snapshot->>'name' as name
    from public.auctions a join closed c on c.opening_day=a.black_market_day
    where a.is_black_market and a.status='sold'
    order by a.black_market_day, a.current_price desc, a.id
  ), highlights as (
    select black_market_day, current_price, jsonb_build_object(
      'id', id, 'name', name, 'amount', current_price, 'openingDay', black_market_day
    ) as sale from records
  ), totals as (
    select p.opening_day, coalesce(sum(a.current_price),0) as total, count(a.id) as sold
    from page p left join public.auctions a on a.black_market_day=p.opening_day
      and a.is_black_market and a.status='sold'
    group by p.opening_day
  )
  select jsonb_build_object(
    'record', (select sale from highlights order by current_price desc, black_market_day desc limit 1),
    'editions', coalesce((select jsonb_agg(jsonb_build_object(
      'openingDay', t.opening_day, 'total', t.total, 'sold', t.sold, 'record', h.sale
    ) order by t.opening_day desc)
    from totals t left join highlights h on h.black_market_day=t.opening_day),'[]'::jsonb),
    'hasMore', exists(select 1 from closed where opening_day < (select min(opening_day) from page))
  ) into results;
  return results;
end $$;
revoke all on function public.get_black_market_history(date) from public, anon, service_role;
grant execute on function public.get_black_market_history(date) to authenticated;
notify pgrst, 'reload schema';

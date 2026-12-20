begin;
set local lock_timeout = '3s';

-- Keep ownership changes and catalogue edits in the same order, including a
-- first acquisition that is not visible yet to the catalogue transaction.
-- Lock only the cards in this batch, in a consistent order, before progress.
do $patch$
declare
  src text := pg_get_functiondef('public.apply_owned_card_deltas(uuid,jsonb)'::regprocedure);
  marker text := $old$perform pg_advisory_xact_lock(hashtextextended('player-progress:'||p_user::text,0));$old$;
begin
  if array_length(string_to_array(src, marker), 1) is distinct from 2 then
    raise exception 'Unexpected apply_owned_card_deltas definition';
  end if;
  execute replace(src, marker, $new$
    perform c.id from jsonb_object_keys(p_deltas) as d(key)
    join public.cards c on c.id=d.key::uuid order by c.id for share of c;
    $new$ || marker || $new$

    -- The discovery trigger excludes evolved copies. An evolved card can
    -- nevertheless be the first copy in stock. Do not award a discovery.
    insert into public.user_seen_cards(user_id,card_id)
      select p_user,d.key::uuid from jsonb_each_text(p_deltas) d
      where d.value::bigint>0 and not exists (
        select from public.user_seen_cards s where s.user_id=p_user and s.card_id=d.key::uuid
      )
      on conflict do nothing;
  $new$);
end;
$patch$;

-- Reclassify the contribution of the edited cards once per owner, after all
-- rows of the catalogue statement have their final values. No inventory
-- events, discoveries, peak counters, achievements or payments are replayed.
create function public.reclassify_owned_progress() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  owner_delta record;
begin
  for owner_delta in
    with edited as materialized (
      select n.id, o.rarete_base old_rarity, n.rarete_base new_rarity,
             o.categorie old_category, n.categorie new_category
      from previous_catalogue o join current_catalogue n using (id)
      where (o.rarete_base,o.categorie) is distinct from (n.rarete_base,n.categorie)
    ), copies as (
      select u.user_id,u.card_id,count(*) qty
      from edited e join public.user_cards u on u.card_id=e.id
      group by u.user_id,u.card_id
    ), amounts as (
      select c.user_id,d.metric,sum(d.delta)::bigint amount
      from copies c join edited e on e.id=c.card_id
      cross join lateral (values
        ('owned_rarity:'||e.old_rarity::text,-c.qty),
        ('owned_rarity:'||e.new_rarity::text, c.qty),
        ('owned_category:'||e.old_category,-1),
        ('owned_category:'||e.new_category, 1)
      ) d(metric,delta)
      where d.metric is not null
      group by c.user_id,d.metric having sum(d.delta)<>0
    )
    select user_id,jsonb_object_agg(metric,amount) deltas from amounts
    where not exists (select from public.account_deletion_log l where l.user_id=amounts.user_id)
    group by user_id order by user_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('player-progress:'||owner_delta.user_id::text,0));
    insert into public.user_progress_counters as p(user_id,metric,value)
      select owner_delta.user_id,key,greatest(0,value::bigint)
      from jsonb_each_text(owner_delta.deltas)
      on conflict(user_id,metric) do update
      set value=greatest(0,p.value+(owner_delta.deltas->>excluded.metric)::bigint);
  end loop;
  return null;
end;
$$;
revoke all on function public.reclassify_owned_progress() from public,anon,authenticated,service_role;
create trigger cards_reclassify_owned_progress after update on public.cards
  referencing old table as previous_catalogue new table as current_catalogue
  for each statement execute function public.reclassify_owned_progress();

-- One-time repair. The full scans only identify discrepancies. Take the
-- existing progress lock for affected accounts, then re-read in a new
-- READ COMMITTED statement, so a concurrent pack/trade is never overwritten.
do $stock$
declare
  mismatch record;
  actual bigint;
begin
  for mismatch in
    with inventory as (
      select user_id,card_id,count(*) qty from public.user_cards group by user_id,card_id
    )
    select user_id,card_id from inventory i full join public.user_seen_cards s using(user_id,card_id)
    where coalesce(i.qty,0)<>coalesce(s.owned_copies,0)
    order by user_id,card_id
  loop
    perform pg_advisory_xact_lock(hashtextextended('player-progress:'||mismatch.user_id::text,0));
    if exists (select from public.account_deletion_log where user_id=mismatch.user_id) then
      continue;
    end if;
    select count(*) into actual from public.user_cards
      where user_id=mismatch.user_id and card_id=mismatch.card_id;
    if actual=0 then
      update public.user_seen_cards set owned_copies=0
        where user_id=mismatch.user_id and card_id=mismatch.card_id and owned_copies<>0;
    else
      insert into public.user_seen_cards as s(user_id,card_id,owned_copies)
        values(mismatch.user_id,mismatch.card_id,actual)
        on conflict(user_id,card_id) do update set owned_copies=excluded.owned_copies
        where s.owned_copies<>excluded.owned_copies;
    end if;
  end loop;
end;
$stock$;

-- The repaired stock has one row per distinct card. Include obsolete metric
-- keys in the comparison so renamed categories are reset to zero as well.
create function pg_temp.owned_progress_diff(players uuid[])
returns table(user_id uuid,metric text,expected bigint)
language sql stable set search_path = '' as $$
  with counted as (
    select s.user_id,
      case when grouping(c.rarete_base)=0 then 'owned_rarity:'||c.rarete_base::text
           when grouping(c.categorie)=0 then 'owned_category:'||c.categorie
           else 'owned_unique' end metric,
      case when grouping(c.rarete_base)=0 then sum(s.owned_copies)::bigint else count(*) end qty
    from public.user_seen_cards s join public.cards c on c.id=s.card_id
    where s.owned_copies>0 and (players is null or s.user_id=any(players))
    group by grouping sets ((s.user_id,c.rarete_base),(s.user_id,c.categorie),(s.user_id))
    having grouping(c.categorie)=1 or c.categorie is not null
  ), stored as (
    select p.user_id,p.metric,p.value from public.user_progress_counters p
    where (players is null or p.user_id=any(players))
      and (p.metric='owned_unique' or starts_with(p.metric,'owned_category:') or starts_with(p.metric,'owned_rarity:'))
  )
  select user_id,metric,coalesce(c.qty,0)
  from counted c full join stored p using(user_id,metric)
  where coalesce(c.qty,0)<>coalesce(p.value,0)
    and not exists (select from public.account_deletion_log l where l.user_id=coalesce(c.user_id,p.user_id))
$$;

do $reconcile$
declare
  affected uuid[];
  player uuid;
begin
  select array_agg(distinct user_id order by user_id) into affected from pg_temp.owned_progress_diff(null);
  if affected is null then return; end if;
  foreach player in array affected loop
    perform pg_advisory_xact_lock(hashtextextended('player-progress:'||player::text,0));
  end loop;
  insert into public.user_progress_counters(user_id,metric,value)
    select user_id,metric,expected from pg_temp.owned_progress_diff(affected)
    on conflict(user_id,metric) do update set value=excluded.value;
end;
$reconcile$;
drop function pg_temp.owned_progress_diff(uuid[]);

commit;

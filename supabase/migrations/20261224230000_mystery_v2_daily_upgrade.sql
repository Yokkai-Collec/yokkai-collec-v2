begin;
set local lock_timeout = '5s';

-- Upgrade the published two-slot V2 before the finale migration. No replay of
-- the original migrations, no new draw for a sold auction or a pending choice.
-- Local previews may already have the daily engine or the market protection.
do $preflight$
begin
  if to_regprocedure('public.mystery_v1_window(timestamptz)') is null then
    -- Serialize with the opener. An in-flight old V2 may have a different
    -- closing hour, price pool and licence. Finish it under its original rules.
    perform 1 from public.event_runtime_config where singleton for update;
    if exists(select from public.mystery_v2_rounds r join public.auctions a
              on a.id=r.auction_id where a.status='active') then
      raise exception 'MYSTERY_V2_ROUND_IN_PROGRESS'
        using hint='Retry between V2 auctions after the old round settles. Pending choices are safe.';
    end if;
  end if;
end $preflight$;

-- Before certificates existed, the auction snapshot was the durable reference
-- even when the awarded copy was consumed. Number only those legacy records.
do $origins$
begin
  if not exists (select from pg_attribute where attrelid='public.mystery_special_editions'::regclass
                 and attname='issued_id' and not attisdropped) then
    alter table public.mystery_special_editions add column card_id uuid, add column issued_id bigint;
    with origins as (
      select e.auction_id,coalesce((a.card_snapshot->>'id')::uuid,c.card_id) as card_id,
        row_number() over(order by e.closed_at,e.auction_id) as issued_id
      from public.mystery_special_editions e
      left join public.auctions a on a.id=e.auction_id
      left join public.user_cards c on c.id=coalesce(e.evolved_instance_id,e.card_instance_id)
    )
    update public.mystery_special_editions e set card_id=o.card_id,issued_id=o.issued_id
      from origins o where e.auction_id=o.auction_id;
    if exists(select from public.mystery_special_editions where card_id is null) then
      raise exception 'MYSTERY_EDITION_ORIGIN_MISSING';
    end if;
    alter table public.mystery_special_editions alter column card_id set not null,
      alter column issued_id set not null;
    alter table public.mystery_special_editions alter column issued_id add generated always as identity;
    perform setval('public.mystery_special_editions_issued_id_seq',
      coalesce(max(issued_id),0)+1,false) from public.mystery_special_editions;
    revoke all on sequence public.mystery_special_editions_issued_id_seq from public,anon,authenticated,service_role;
    create unique index mystery_card_issues on public.mystery_special_editions(card_id,issued_id);
  end if;

  -- One local preview moved the stamp trigger to the second migration.
  -- An interrupted upgrade can therefore leave a sold V2 without its stamp.
  -- Recover only confirmed prizes still linked to their original copy.
  if not exists(select from pg_trigger where tgrelid='public.auctions'::regclass
                and tgname='stamp_mystery_special_edition') then
    lock table public.auctions in share row exclusive mode;
    with recovered as (
      insert into public.mystery_special_editions
        (card_instance_id,card_id,auction_id,closed_at,participants)
      select c.id,c.card_id,a.id,a.ends_at,r.participants
      from public.mystery_v2_rounds r join public.auctions a on a.id=r.auction_id
      join public.user_cards c on c.id=a.card_instance_id and c.card_id=(a.card_snapshot->>'id')::uuid
      where a.is_mystery and a.status='sold' and r.participants>=100 and r.chosen is not null
        and not exists(select from public.mystery_special_editions e where e.auction_id=a.id)
      order by a.ends_at,a.id
      returning auction_id,closed_at,participants
    )
    update public.auctions a set card_snapshot=a.card_snapshot || jsonb_build_object(
      'mysteryEdition',jsonb_build_object('closedAt',r.closed_at,'participants',r.participants))
      from recovered r where a.id=r.auction_id;
  end if;
end $origins$;

-- A serial counts issues of this catalogue card, even after destruction. Only
-- surviving copies count towards circulation. Infinity carries its source number.
create or replace function public.get_mystery_certificate(p_instance_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (
    select jsonb_build_object(
      'date', e.closed_at, 'participants', e.participants,
      'firstOwner', profile.pseudo,
      'serial', (select count(*) from public.mystery_special_editions s
                 where s.card_id=e.card_id and s.issued_id<=e.issued_id),
      'copies', (select count(*) from public.mystery_special_editions s
                 join public.user_cards c on c.id=coalesce(s.evolved_instance_id,s.card_instance_id)
                 where s.card_id=e.card_id)
    )
    from public.mystery_special_editions e
    join public.user_cards current_copy on current_copy.id=p_instance_id
    left join public.auctions a on a.id=e.auction_id
    left join public.user_profiles profile on profile.user_id=a.buyer_id
      and not exists(select from public.account_deletion_log d where d.user_id=a.buyer_id)
    where (e.card_instance_id=p_instance_id or e.evolved_instance_id=p_instance_id)
      and current_copy.card_id=e.card_id
  );
end $$;
revoke all on function public.get_mystery_certificate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_mystery_certificate(uuid) to authenticated;

create or replace function public.stamp_mystery_special_edition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  -- Eligibility is fixed at V2 closure, including a claim after deactivation.
  select participants into total from public.mystery_v2_rounds where auction_id=new.id;
  if total >= 100 then
    insert into public.mystery_special_editions
      (card_instance_id, card_id, auction_id, closed_at, participants)
      values (new.card_instance_id, (new.card_snapshot->>'id')::uuid, new.id, new.ends_at, total);
    new.card_snapshot := new.card_snapshot || jsonb_build_object(
      'mysteryEdition', jsonb_build_object('closedAt', new.ends_at, 'participants', total)
    );
  end if;
  return new;
end $$;
revoke all on function public.stamp_mystery_special_edition() from public, anon, authenticated, service_role;

-- Only the winner's final copy, never an unclaimed draw or a regular resale.
create or replace trigger stamp_mystery_special_edition
before update of status, card_instance_id on public.auctions
for each row when (new.is_mystery and new.status = 'sold' and new.buyer_id is not null
  and old.card_instance_id is null and new.card_instance_id is not null)
execute function public.stamp_mystery_special_edition();

-- Keep the existing settlement locks, price checks, fees and transfer logic.
-- The legacy single-copy RPC has no confirmation, so it can only sell ordinary copies.
do $market$
declare
  definition text := pg_get_functiondef('public.fill_market_request(uuid,uuid)'::regprocedure);
  signature constant text := 'public.fill_market_request(p_id uuid, p_copy_id uuid)';
  owned constant text := 'if not found or uc.user_id is distinct from player then raise exception ''CARD_NOT_OWNED''; end if;';
  patch record;
begin
  if to_regprocedure('public.settle_request_copy(uuid,uuid,boolean)') is not null then return; end if;
  if cardinality(string_to_array(definition,signature))<>2 or
     cardinality(string_to_array(definition,owned))<>2 then
    raise exception 'MYSTERY_SALE_PATCH_MISSING';
  end if;
  definition := replace(definition, signature,
    'public.settle_request_copy(p_id uuid, p_copy_id uuid, confirmed_mystery boolean)');
  execute replace(definition,owned,owned || $guard$
    if confirmed_mystery is not true and exists(
      select from public.mystery_special_editions e
      where e.card_instance_id=uc.id or e.evolved_instance_id=uc.id
    ) then raise exception 'REQUEST_MYSTERY_CONFIRMATION'; end if;
  $guard$);
  alter function public.settle_request_copy(uuid,uuid,boolean) security invoker;
  revoke all on function public.settle_request_copy(uuid,uuid,boolean) from public,anon,authenticated,service_role;

  for patch in select * from (values
    ('public.browse_market_requests(jsonb,text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid)'::regprocedure,
     'jsonb_build_object(''id'',uc.id,''obtainedAt'',uc.date_obtention)',
     $copies$jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention,'isMystery',exists(
       select from public.mystery_special_editions e
       where e.card_instance_id=uc.id or e.evolved_instance_id=uc.id
     ))$copies$),
    ('public.sell_request_copies(jsonb,boolean)'::regprocedure,
     's.price as quote from jsonb_to_recordset(p_sales) as s(id uuid,copy_id uuid,price int)',
     's.price as quote,s.confirmed_mystery from jsonb_to_recordset(p_sales) as s(id uuid,copy_id uuid,price int,confirmed_mystery uuid)'),
    ('public.sell_request_copies(jsonb,boolean)'::regprocedure,
     'public.fill_market_request(item.id,item.copy_id)',
     'public.settle_request_copy(item.id,item.copy_id,item.confirmed_mystery=item.copy_id)')
  ) as patches(proc,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.proc);
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_SALE_PATCH_MISSING %',patch.proc;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $market$;

create or replace function public.fill_market_request(p_id uuid, p_copy_id uuid)
returns jsonb language sql security definer set search_path = '' as $$
  select public.assert_player_not_banned();
  select public.settle_request_copy(p_id,p_copy_id,false)
$$;

do $daily$
declare
  definition text;
  patch record;
begin
  if to_regprocedure('public.mystery_v1_window(timestamptz)') is not null then return; end if;

-- The 9-hour duration belongs only to Mystery. Existing V1 rows and ordinary
-- auction durations stay valid, including the historic 23-hour slot.
alter table public.auctions
  drop constraint auctions_duration_minutes_check,
  drop constraint auctions_mystery_shape,
  add constraint auctions_duration_minutes_check check (
    duration_minutes in (15,30,60,240,720,1440)
    or (is_mystery and duration_minutes in (420,540,900,1380))),
  add constraint auctions_mystery_shape check (
    (not is_mystery and mystery_day is null and mystery_lr_chance is null and mystery_misses is null)
    or (is_mystery and seller_id is null and mystery_day is not null and starting_price=50
      and duration_minutes in (420,540,900,1380,1440)
      and (mystery_lr_chance is null)=(mystery_misses is null)
      and (status<>'active' or (card_instance_id is null and card_snapshot is null))));

-- One calendar for the opener and the countdown. Before noon the latest window
-- is yesterday's closed sale. Calculate the next noon in Paris, even across DST.
alter function public.mystery_auction_window(timestamptz) rename to mystery_v1_window;
create function public.mystery_auction_window(p_now timestamptz)
returns table(starts timestamptz,finishes timestamptz,next_start timestamptz,slot smallint)
language plpgsql stable set search_path='' as $$
declare
  local_now timestamp := p_now at time zone 'Europe/Paris';
  d date := local_now::date - case when local_now::time < time '12:00' then 1 else 0 end;
begin
  if (select mystery_v2_enabled from public.event_runtime_config where singleton) then
    return query select (d+time '12:00') at time zone 'Europe/Paris',
      (d+time '21:00') at time zone 'Europe/Paris',
      (d+1+time '12:00') at time zone 'Europe/Paris',12::smallint;
  else
    return query select * from public.mystery_v1_window(p_now);
  end if;
end $$;
revoke all on function public.mystery_auction_window(timestamptz) from public,anon,authenticated,service_role;

alter table public.mystery_v2_rounds
  add column second_wind_from public.card_rarity,
  add constraint mystery_v2_second_wind_check check (second_wind_from is null or
    (edition='classic' and participants is not null and participants between 30 and 99
     and second_wind_from in ('R','SR')));

-- Percentages. LR and R are absolute shares. SSR is rolled after a missed LR.
-- Second Wind can only upgrade the remaining R/SR pool, once per auction.
create or replace function public.mystery_v2_rates(kind text, n integer, misses integer)
returns jsonb language sql immutable strict set search_path = '' as $$
  with tier as (
    select case kind when 'legendary' then 100 when 'premium' then premium else classic end direct_lr,
      case kind when 'legendary' then 0 when 'premium' then premium_ssr else classic_ssr end conditional_ssr,
      case when kind='classic' then classic_r else 0 end base_r,
      case when kind='classic' then second_wind else 0 end wind
    from (values
      ( 0,   1, 60, 4,  0,  3,  8),
      ( 5, 1.5, 55, 4,  0,  4,  8),
      (10,   2, 50, 4,  0,  5,  8),
      (15,   3, 40, 4,  0,  7,  8),
      (20,   5, 30, 6,  0, 10, 12),
      (30,   8, 20, 6, 10, 15, 16),
      (50,  12,  0, 6, 12, 25, 19),
      (75,  12,  0, 6, 15, 25, 21)
    ) as tiers(threshold,classic,classic_r,classic_ssr,second_wind,premium,premium_ssr)
    where threshold<=n order by threshold desc limit 1
  ), pool as (
    select *, (100-direct_lr)*(100-conditional_ssr)*0.01 as low from tier
  ), final as (
    select *, direct_lr + low*wind*0.01*0.25 as lr from pool
  )
  -- At 100+ preserve the full previous LR chance, then guarantee SSR on a miss.
  -- Never roll Second Wind again against this already upgraded LR probability.
  select jsonb_build_object(
    'lr', lr,
    'ssr', case when n>=100 then 100-lr else 100-direct_lr-low + low*wind*0.01*0.75 end,
    'sr', case when n>=100 then 0 else (low-base_r)*(100-wind)*0.01 end,
    'r', base_r*(100-wind)*0.01,
    'baseLr', case when n>=100 then lr else direct_lr end,
    'baseR', base_r,
    'secondWind', case when n>=100 then 0 else wind end,
    'ssrIfNotLr', case when n>=100 and kind<>'legendary' then 100 else conditional_ssr end,
    'minimum', case when kind='legendary' then 'LR' when n>=100 then 'SSR'
                    when base_r=0 then 'SR' else 'R' end,
    'shiny', case when kind<>'legendary' then 0 when misses>=20 then 100
      when misses=19 then 50 when misses=18 then 30 when misses=17 then 20
      when misses=16 then 15 when misses=15 then 10 when misses>=13 then 8
      when misses>=10 then 5 when misses>=5 then 3 else 1 end,
    'doubleChoice', n>=75, 'special', n>=100)
  from final
$$;
revoke all on function public.mystery_v2_rates(text,integer,integer) from public, anon, authenticated, service_role;

-- Only the creator calls this, under its existing singleton lock. Choose a clue
-- pool, not a prize. All possible rarities must support a pair from this license.
create or replace function public.open_mystery_v2(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  roll float8 := random();
  kind text := case when roll < 0.70 then 'classic' when roll < 0.95 then 'premium' else 'legendary' end;
  streak integer;
begin
  select mystery_shiny_misses into streak from public.event_runtime_config
    where singleton and mystery_v2_enabled;
  if not found then return; end if;
  insert into public.mystery_v2_rounds(auction_id,edition,misses,category,license)
    select p_id,kind,streak,categorie,franchise from public.cards
    where not event_only and nullif(btrim(franchise),'') is not null and categorie is not null
    group by categorie,franchise
    having count(*) filter(where rarete_base='LR')>=2
      and (kind='legendary' or (count(*) filter(where rarete_base='SSR')>=2
        and count(*) filter(where rarete_base='SR')>=2))
      and (kind<>'classic' or count(*) filter(where rarete_base='R')>=2)
    order by random() limit 1;
  if not found then raise exception 'MYSTERY_V2_NO_ELIGIBLE_LICENSE'; end if;
end $$;
revoke all on function public.open_mystery_v2(uuid) from public, anon, authenticated, service_role;

create or replace function public.close_mystery_v2(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  r public.mystery_v2_rounds%rowtype;
  sale public.auctions%rowtype;
  n integer;
  rates jsonb;
  tier public.card_rarity;
  wind_from public.card_rarity;
  low numeric;
  shiny boolean;
  prizes jsonb;
  required integer;
begin
  select * into strict sale from public.auctions where id=p_id and is_mystery and status='active' for update;
  select * into strict r from public.mystery_v2_rounds where auction_id=sale.id for update;
  select count(distinct bidder_id) into n from public.bids where auction_id=sale.id;
  update public.mystery_v2_rounds set participants=n where auction_id=sale.id;
  if sale.buyer_id is null then
    update public.auctions set status='expired' where id=sale.id;
    return;
  end if;
  rates := public.mystery_v2_rates(r.edition,n,r.misses);
  if random()*100 < (rates->>'baseLr')::numeric then
    tier := 'LR';
  elsif random()*100 < (rates->>'ssrIfNotLr')::integer then
    tier := 'SSR';
  else
    low := (100-(rates->>'baseLr')::numeric)*(100-(rates->>'ssrIfNotLr')::integer)*0.01;
    tier := (case when random()*low < (rates->>'baseR')::numeric then 'R' else 'SR' end)::public.card_rarity;
    if random()*100 < (rates->>'secondWind')::integer then
      wind_from := tier;
      tier := (case when random()<0.75 then 'SSR' else 'LR' end)::public.card_rarity;
    end if;
  end if;
  shiny := tier='LR' and random()*100 < (rates->>'shiny')::integer;
  required := case when n>=75 then 2 else 1 end;
  select jsonb_agg(jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,
    'anime',c.franchise,'liveFranchise',true,'rarity',tier,'image',c.image_url,
    'catalogueImage',c.image_url,'shiny',shiny,'isEvolved',false) order by c.draw_order)
    into prizes
    from (select *,random() draw_order from public.cards
      where not event_only and rarete_base=tier and franchise=r.license and categorie=r.category
      order by draw_order limit required for share) c;
  if coalesce(jsonb_array_length(prizes),0)<>required then
    -- A catalogue edit removed the announced pool. Do not silently downgrade.
    perform public.credit_karas(sale.buyer_id,sale.current_price);
    update public.auctions set status='expired',buyer_id=null where id=sale.id;
    raise warning 'MYSTERY_V2_POOL_REFUNDED %',sale.id;
    return;
  end if;
  if r.edition='legendary' then
    update public.event_runtime_config set mystery_shiny_misses=
      case when shiny then 0 else least(20,r.misses+1) end where singleton;
  elsif wind_from is not null then
    update public.mystery_v2_rounds set second_wind_from=wind_from where auction_id=sale.id;
  end if;
  -- Settle the price once. The result feed only displays awarded snapshots.
  update public.auctions set status='sold' where id=sale.id;
  if required=1 then
    perform public.award_mystery_v2(sale.id,sale.buyer_id,prizes->0);
  else
    update public.mystery_v2_rounds set options=prizes,
      first_card=(prizes->0->>'id')::uuid, second_card=(prizes->1->>'id')::uuid,
      deadline=clock_timestamp()+interval '48 hours',fallback=floor(random()*2)::integer
      where auction_id=sale.id;
  end if;
  insert into public.notifications(user_id,type,reference_id)
    select distinct bidder_id,'mystery_auction_result',sale.id from public.bids
    where auction_id=sale.id and bidder_id is not null on conflict do nothing;
end $$;
revoke all on function public.close_mystery_v2(uuid) from public, anon, authenticated, service_role;

create or replace function public.choose_mystery_card(p_auction_id uuid, p_choice integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_choice is null or p_choice not in (0,1) then raise exception 'INVALID_MYSTERY_CHOICE'; end if;
  return public.resolve_mystery_v2(p_auction_id,player,p_choice);
end $$;
revoke all on function public.choose_mystery_card(uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.choose_mystery_card(uuid,integer) to authenticated;

-- Public part of an already authorized get_auction. No raw pool, roll or fallback.
create or replace function public.mystery_v2_payload(p_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.mystery_v2_rounds%rowtype;
  n integer;
  rates jsonb;
  finish timestamptz;
  opening timestamptz;
  sold boolean;
  next_streak integer;
begin
  select * into r from public.mystery_v2_rounds where auction_id=p_id;
  if not found then return '{}'::jsonb; end if;
  select created_at,ends_at,status='sold' into opening,finish,sold from public.auctions where id=p_id;
  n := coalesce(r.participants,(select count(distinct bidder_id) from public.bids where auction_id=p_id));
  rates := public.mystery_v2_rates(r.edition,n,r.misses);
  select mystery_shiny_misses into next_streak from public.event_runtime_config where singleton;
  return jsonb_build_object('mysteryLrChance',(rates->>'lr')::numeric/100,'mysteryMisses',null,
    'mysteryV2',jsonb_build_object('edition',r.edition,'participants',n,'rates',rates,
      'secondWindFrom',case when sold then r.second_wind_from end,
      'nextShiny',public.mystery_v2_rates('legendary',0,next_streak)->'shiny',
      'category',case when statement_timestamp()>=opening+(finish-opening)/2 then r.category end,
      'license',case when statement_timestamp()>=finish-interval '2 hours' then r.license end,
      'options',r.options,'deadline',r.deadline,'chosen',r.chosen,'automatic',r.automatic));
end $$;
revoke all on function public.mystery_v2_payload(uuid) from public, anon, authenticated, service_role;

-- Only resolve public profiles for the distinct winners on the visible page.
-- A sold double draw has no snapshot until the final card is chosen.
create or replace function public.list_mystery_auction_history_page(p_before timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (
    with editions as (
      select id,mystery_day,card_snapshot,current_price,
        case when status='sold' then buyer_id end as winner_id,
        (mystery_day+make_time(mystery_slot,0,0)) at time zone 'Europe/Paris' as edition_at
      from public.auctions
      where is_mystery and status in ('sold','expired') and card_snapshot is not null
    ), candidates as materialized (
      select * from editions where p_before is null or edition_at<p_before order by edition_at desc limit 13
    ), page as (
      select * from candidates order by edition_at desc limit 12
    ), winners as materialized (
      select p.user_id,p.pseudo,p.avatar_url,public.billing_profile_cosmetics(p.user_id) as info
      from (select distinct winner_id from page where winner_id is not null) ids
      join public.user_profiles p on p.user_id=ids.winner_id
    )
    select jsonb_build_object(
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'id',a.id,'day',a.mystery_day,'editionAt',a.edition_at,'card',a.card_snapshot,
        'amount',a.current_price,'special',coalesce(r.participants>=100,false),
        'winner',case when w.user_id is not null then jsonb_build_object(
          'name',w.pseudo,'avatarUrl',w.avatar_url,'mine',w.user_id=player,
          'proMonths',w.info->'proMonths','proStreak',w.info->'proStreak',
          'proBadgeMonth',w.info->'proBadgeMonth','proBadgeOverride',w.info->'proBadgeOverride'
        ) end
      ) order by a.edition_at desc),'[]'::jsonb),
      'nextBefore',case when (select count(*) from candidates)>12 then min(a.edition_at) end
    )
    from page a
    left join public.mystery_v2_rounds r on r.auction_id=a.id
    left join winners w on w.user_id=a.winner_id
  );
end $$;
revoke all on function public.list_mystery_auction_history_page(timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.list_mystery_auction_history_page(timestamptz) to authenticated;

  -- Earlier builds predate chat eligibility checks. Only patch a legacy
  -- definition once, and fail closed on an unknown function body.
  for patch in select * from (values
    ('public.create_daily_mystery_auction()'::regprocedure,
     'select mystery_misses into misses from public.event_runtime_config where singleton for update;',
     'select mystery_misses into misses from public.event_runtime_config where singleton for update;
      -- A flag change during settlement must not mix a V1 slot with a V2 draw.
      select * into w from public.mystery_auction_window(stamp);
      if stamp>=w.finishes then return; end if;'),
    ('public.create_daily_mystery_auction()'::regprocedure,
     'case when w.slot=12 then 420 else 900 end',
     'case when w.slot=20 then 900 else (extract(epoch from w.finishes-w.starts)/60)::int end'),
    ('public.get_mystery_auction_event()'::regprocedure,
     '''nextStartsAt'',next_start,',
     '''nextStartsAt'',next_start,''daily'',(select mystery_v2_enabled from public.event_runtime_config where singleton),'),
    -- System auctions have no seller. A missing seller is never the viewer.
    ('public.billing_base_get_auction_chat(uuid)'::regprocedure,
     'sale.seller_id=player_id or exists(',
     'sale.seller_id is not distinct from player_id or exists('),
    ('public.send_auction_chat_message(uuid,text,text)'::regprocedure,
     'sale.seller_id<>player_id and not exists(',
     'sale.seller_id is distinct from player_id and not exists(')
  ) as patches(signature,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.signature);
    if strpos(definition,patch.replacement)>0 then continue; end if;
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_V2_DAILY_PATCH_MISSING %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $daily$;
notify pgrst,'reload schema';
commit;

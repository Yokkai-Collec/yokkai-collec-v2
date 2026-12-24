begin;
set local lock_timeout = '5s';

-- Opt in only at the next opening. Existing auctions, V1 odds and V1 streak survive.
alter table public.event_runtime_config
  add column mystery_v2_enabled boolean not null default false,
  add column mystery_shiny_misses integer not null default 0
    check (mystery_shiny_misses between 0 and 20);

-- Private until the scheduled clues / settlement. Pending choices are snapshots,
-- never inventory. Protect the two catalogue references until the decision.
create table public.mystery_v2_rounds (
  auction_id uuid primary key references public.auctions(id) on delete cascade,
  edition text not null check (edition in ('classic','premium','legendary')),
  misses integer not null check (misses between 0 and 20),
  category text not null,
  license text not null,
  participants integer check (participants >= 0),
  options jsonb check (jsonb_array_length(options) = 2),
  first_card uuid references public.cards(id),
  second_card uuid references public.cards(id),
  deadline timestamptz,
  fallback smallint check (fallback in (0,1)),
  chosen smallint check (chosen in (0,1)),
  automatic boolean,
  check (first_card <> second_card),
  check ((deadline is null and options is null and fallback is null and chosen is null
          and first_card is null and second_card is null)
      or (deadline is not null and options is not null and fallback is not null
          and participants >= 75 and
          ((chosen is null and first_card is not null and second_card is not null)
           or (chosen is not null and first_card is null and second_card is null))))
);
create index mystery_v2_due on public.mystery_v2_rounds(deadline)
  where deadline is not null and chosen is null;
alter table public.mystery_v2_rounds enable row level security;
revoke all on public.mystery_v2_rounds from public, anon, authenticated, service_role;

-- Percentages, including the conditional SSR roll. Never stack LR tiers.
create function public.mystery_v2_rates(kind text, n integer, misses integer)
returns jsonb language sql immutable strict set search_path = '' as $$
  select jsonb_build_object(
    'lr', case kind when 'legendary' then 100 when 'premium' then premium else classic end,
    'ssrIfNotLr', case when kind='legendary' then 0 when n>=100 then 100
      else (case when kind='premium' then 2 else 1 end) * (case when n>=20 then 6 else 4 end) end,
    'minimum', case when kind='legendary' then 'LR' when n>=100 then 'SSR'
                    when kind='premium' then 'SR' else 'R' end,
    'shiny', case when kind<>'legendary' then 0 when misses>=20 then 100
      when misses=19 then 50 when misses=18 then 30 when misses=17 then 20
      when misses=16 then 15 when misses=15 then 10 when misses>=13 then 8
      when misses>=10 then 5 when misses>=5 then 3 else 1 end,
    'doubleChoice', n>=75, 'special', n>=100)
  from (values (0,1,3),(5,1.5,4),(10,2,5),(15,3,7),(20,5,10),(30,8,15),(50,12,25))
    as tiers(threshold,classic,premium)
  where threshold<=n order by threshold desc limit 1
$$;
revoke all on function public.mystery_v2_rates(text,integer,integer) from public, anon, authenticated, service_role;

-- Only the creator calls this, under its existing singleton lock. Choose a clue
-- pool, not a prize. All possible rarities must support a pair from this license.
create function public.open_mystery_v2(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  roll float8 := random();
  kind text := case when roll < 0.80 then 'classic' when roll < 0.97 then 'premium' else 'legendary' end;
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
        and count(*) filter(where rarete_base::text=case when kind='premium' then 'SR' else 'R' end)>=2))
    order by random() limit 1;
  if not found then raise exception 'MYSTERY_V2_NO_ELIGIBLE_LICENSE'; end if;
end $$;
revoke all on function public.open_mystery_v2(uuid) from public, anon, authenticated, service_role;

-- One mint path for immediate awards, manual decisions and automatic choices.
-- Both callers hold the auction lock, and only the opening bid escrow is spent.
create function public.award_mystery_v2(p_id uuid, player uuid, prize jsonb)
returns void language plpgsql set search_path = '' as $$
declare copy_id uuid;
begin
  perform 1 from public.user_profiles where user_id=player for update;
  if not found then raise exception 'MYSTERY_WINNER_MISSING'; end if;
  insert into public.user_cards(user_id,card_id,date_obtention,rarity,is_shiny,is_evolved,is_first_owner)
    values(player,(prize->>'id')::uuid,clock_timestamp(),(prize->>'rarity')::public.card_rarity,
           (prize->>'shiny')::boolean,false,prize->>'rarity'='LR') returning id into copy_id;
  update public.auctions set card_instance_id=copy_id,card_snapshot=prize
    where id=p_id and is_mystery and status='sold' and buyer_id=player and card_instance_id is null;
  if not found then raise exception 'MYSTERY_ALREADY_AWARDED'; end if;
end $$;
revoke all on function public.award_mystery_v2(uuid,uuid,jsonb) from public, anon, authenticated, service_role;

create function public.close_mystery_v2(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  r public.mystery_v2_rounds%rowtype;
  sale public.auctions%rowtype;
  n integer;
  rates jsonb;
  tier public.card_rarity;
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
  tier := (case when random()*100 < (rates->>'lr')::numeric then 'LR'
           when random()*100 < (rates->>'ssrIfNotLr')::integer then 'SSR'
           else rates->>'minimum' end)::public.card_rarity;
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

-- The claim and worker acquire locks in the same order as settlement.
-- After the deadline a late request can only observe / apply the saved fallback.
create function public.resolve_mystery_v2(p_id uuid, player uuid, p_choice integer)
returns integer language plpgsql set search_path = '' as $$
declare
  winner uuid;
  r public.mystery_v2_rounds%rowtype;
  selected integer;
  expired boolean;
begin
  select buyer_id into winner from public.auctions
    where id=p_id and status='sold' and is_mystery for update;
  if not found or (player is not null and winner is distinct from player) then
    raise exception 'MYSTERY_CHOICE_UNAVAILABLE';
  end if;
  select * into r from public.mystery_v2_rounds where auction_id=p_id for update;
  if r.options is null then raise exception 'MYSTERY_CHOICE_UNAVAILABLE'; end if;
  if r.chosen is not null then return r.chosen; end if;
  expired := clock_timestamp()>=r.deadline;
  if not expired and (player is null or p_choice is null or p_choice not in (0,1)) then
    raise exception 'INVALID_MYSTERY_CHOICE';
  end if;
  selected := case when expired then r.fallback else p_choice end;
  -- Deleted accounts have no remaining inventory. Never transfer their prize.
  if winner is not null then
    perform public.award_mystery_v2(p_id,winner,r.options->selected);
  end if;
  update public.mystery_v2_rounds set chosen=selected,automatic=expired,
    first_card=null,second_card=null where auction_id=p_id;
  return selected;
end $$;
revoke all on function public.resolve_mystery_v2(uuid,uuid,integer) from public, anon, authenticated, service_role;

create function public.choose_mystery_card(p_auction_id uuid, p_choice integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if p_choice is null or p_choice not in (0,1) then raise exception 'INVALID_MYSTERY_CHOICE'; end if;
  return public.resolve_mystery_v2(p_auction_id,player,p_choice);
end $$;
revoke all on function public.choose_mystery_card(uuid,integer) from public, anon, authenticated, service_role;
grant execute on function public.choose_mystery_card(uuid,integer) to authenticated;

create function public.expire_mystery_choices() returns void
language plpgsql set search_path = '' as $$
declare target uuid;
begin
  for target in select a.id from public.mystery_v2_rounds r join public.auctions a on a.id=r.auction_id
    where r.chosen is null and r.deadline<=statement_timestamp() and a.status='sold'
    order by r.deadline limit 32 for update of a skip locked
  loop
    begin
      perform public.resolve_mystery_v2(target,null,null);
    exception when deadlock_detected or lock_not_available then
      raise warning 'MYSTERY_CHOICE_DEFERRED %',target;
    end;
  end loop;
end $$;
revoke all on function public.expire_mystery_choices() from public, anon, authenticated, service_role;
select cron.schedule('expire-mystery-choices','* * * * *','select public.expire_mystery_choices();');

-- Public part of an already authorized get_auction. No raw pool, roll or fallback.
create function public.mystery_v2_payload(p_id uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
declare
  r public.mystery_v2_rounds%rowtype;
  n integer;
  rates jsonb;
  finish timestamptz;
  opening timestamptz;
  next_streak integer;
begin
  select * into r from public.mystery_v2_rounds where auction_id=p_id;
  if not found then return '{}'::jsonb; end if;
  select created_at,ends_at into opening,finish from public.auctions where id=p_id;
  n := coalesce(r.participants,(select count(distinct bidder_id) from public.bids where auction_id=p_id));
  rates := public.mystery_v2_rates(r.edition,n,r.misses);
  select mystery_shiny_misses into next_streak from public.event_runtime_config where singleton;
  return jsonb_build_object('mysteryLrChance',(rates->>'lr')::numeric/100,'mysteryMisses',null,
    'mysteryV2',jsonb_build_object('edition',r.edition,'participants',n,'rates',rates,
      'nextShiny',public.mystery_v2_rates('legendary',0,next_streak)->'shiny',
      'category',case when statement_timestamp()>=opening+(finish-opening)/2 then r.category end,
      'license',case when statement_timestamp()>=finish-interval '2 hours' then r.license end,
      'options',r.options,'deadline',r.deadline,'chosen',r.chosen,'automatic',r.automatic));
end $$;
revoke all on function public.mystery_v2_payload(uuid) from public, anon, authenticated, service_role;

-- Choices survive logouts and subsequent editions. Only the winner sees this queue.
create function public.my_pending_mystery_choices() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'amount',a.current_price,
      'edition',r.edition,'deadline',r.deadline,'options',r.options,'participants',r.participants)
      order by r.deadline),'[]'::jsonb)
    from public.mystery_v2_rounds r join public.auctions a on r.auction_id=a.id
    where r.deadline>statement_timestamp() and r.chosen is null and a.status='sold' and a.buyer_id=player);
end $$;
revoke all on function public.my_pending_mystery_choices() from public, anon, authenticated, service_role;
grant execute on function public.my_pending_mystery_choices() to authenticated;

-- Preserve the existing calendar, bid locks, escrow and legacy clients.
-- Require unique anchors in the actual installed functions.
do $patch$
declare
  definition text;
  patch record;
begin
  for patch in select * from (values
    ('public.create_daily_mystery_auction()'::regprocedure,
     'if auction_id is null then return; end if;',
     'if auction_id is null then return; end if; perform public.open_mystery_v2(auction_id);'),
    ('public.settle_expired_auctions()'::regprocedure,
     'if sale.is_mystery then',
     'if sale.is_mystery and exists(select from public.mystery_v2_rounds where auction_id=sale.id) then
        perform public.close_mystery_v2(sale.id);
      elsif sale.is_mystery then'),
    -- System auctions have no seller. A missing seller is never the viewer.
    ('public.billing_base_get_auction_chat(uuid)'::regprocedure,
     'sale.seller_id=player_id or exists(',
     'sale.seller_id is not distinct from player_id or exists('),
    ('public.send_auction_chat_message(uuid,text,text)'::regprocedure,
     'sale.seller_id<>player_id and not exists(',
     'sale.seller_id is distinct from player_id and not exists('),
    ('public.get_auction(uuid)'::regprocedure,
     'return result;',
     'if (result->>''isMystery'')::boolean then result:=result || public.mystery_v2_payload(p_auction_id); end if;
      return result;'),
    ('public.list_mystery_auction_history_page(timestamptz)'::regprocedure,
     'select id,mystery_day,card_snapshot,',
     'select id,mystery_day,card_snapshot,current_price,
       coalesce((select r.participants>=100 from public.mystery_v2_rounds r where r.auction_id=auctions.id),false) as special,'),
    ('public.list_mystery_auction_history_page(timestamptz)'::regprocedure,
     '''card'',card_snapshot) order by edition_at',
     '''card'',card_snapshot,''amount'',current_price,''special'',special) order by edition_at'),
    ('public.stamp_mystery_special_edition()'::regprocedure,
     'select count(distinct bidder_id) into total
    from public.bids where auction_id = new.id;',
     'select participants into total from public.mystery_v2_rounds where auction_id=new.id;
      if total is null then
        select count(distinct bidder_id) into total from public.bids where auction_id=new.id;
      end if;')
  ) as patches(signature,anchor,replacement)
  loop
    definition := pg_get_functiondef(patch.signature);
    if cardinality(string_to_array(definition,patch.anchor))<>2 then
      raise exception 'MYSTERY_V2_PATCH_MISSING %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.replacement);
  end loop;
end $patch$;
notify pgrst,'reload schema';
commit;

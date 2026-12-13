begin;
set local lock_timeout='5s';

-- Observation starts on installation. Pair-specific holds require an explicit opt-in.
alter table public.anticheat_runtime_flags drop constraint anticheat_runtime_flags_flag_check;
alter table public.anticheat_runtime_flags add constraint anticheat_runtime_flags_flag_check check(flag in(
  'discord_alerts_v2','graph_detection_v2','risk_score_v2_shadow','quarantine_shadow',
  'quarantine_enforcement','advanced_recovery','automatic_sanctions','automatic_decisions_paused',
  'quarantine_auto_release','ip_cluster_detection','cluster_investigation','referral_evidence_hold',
  'farm_policy_v1','auto_farm_ban','auto_farm_warning','auto_farm_suspension','farm_compensation',
  'referral_farm_sanctions','pair_flow_holds'
));
insert into public.anticheat_runtime_flags(flag,enabled) values('pair_flow_holds',false);

create table public.anticheat_pair_flows (
  donor uuid references auth.users(id) on delete cascade,
  beneficiary uuid references auth.users(id) on delete cascade,
  decision text not null check(decision in ('WATCH','HIGH','VERY_HIGH')),
  evidence jsonb not null,
  evaluated_at timestamptz not null,
  primary key(donor,beneficiary)
);
create table public.anticheat_pair_queue (
  user_id uuid primary key references auth.users(id) on delete cascade,
  due_at timestamptz not null
);
create index anticheat_pair_due on public.anticheat_pair_queue(due_at,user_id);
alter table public.anticheat_pair_flows enable row level security;
alter table public.anticheat_pair_queue enable row level security;
revoke all on public.anticheat_pair_flows, public.anticheat_pair_queue from public,anon,authenticated,service_role;

create index anticheat_pair_from on public.trade_offers(from_user,updated_at)
  where status='accepted';
create index anticheat_pair_to on public.trade_offers(to_user,updated_at)
  where status='accepted';

-- The body also runs standalone for a read-only replay before installation.
-- One row per direction. Never add rarity points and currency together.
create function public.anticheat_pair_report(p_users uuid[],p_as_of timestamptz)
returns table(donor uuid,beneficiary uuid,decision text,evidence jsonb)
language sql stable set search_path='' as $report$
with directions as materialized (
  select t.id,t.updated_at stamp,d.*,count(*) over(partition by d.src) total
  from public.trade_offers t
  cross join lateral (values
    (t.from_user,t.to_user,t.offered_card_ids,t.requested_card_ids,t.offered_karas,t.requested_karas),
    (t.to_user,t.from_user,t.requested_card_ids,t.offered_card_ids,t.requested_karas,t.offered_karas)
  ) d(src,dst,sent,received,paid,returned)
  where t.status='accepted' and t.updated_at>=p_as_of-interval '30 days' and t.updated_at<p_as_of
    and (p_users is null or t.from_user=any(p_users) or t.to_user=any(p_users))
    and (p_users is null or d.src=any(p_users))
    and d.src is not null and d.dst is not null
), candidates as materialized (
  select src,dst,max(total) total,count(*) trades,sum(cardinality(sent)) cards,sum(paid) karas,
    sum(cardinality(received)) back_cards,sum(returned) back_karas
  from directions group by src,dst
  having count(*)>=5 and (sum(cardinality(sent))>=50 or sum(paid)>=10000)
), linked as materialized (
  select c.*,l.* from candidates c
  cross join lateral (select
    exists(select 1 from public.anticheat_device_observations a
      join public.anticheat_device_observations b using(device_identity)
      where a.user_id=c.src and b.user_id=c.dst
      and least(a.last_seen_at,b.last_seen_at)>=p_as_of-interval '7 days'
      and greatest(a.first_seen_at,b.first_seen_at)<p_as_of) device,
    exists(select 1 from public.referrals r where r.referred_id=c.src
      and r.referrer_id=c.dst and r.created_at<p_as_of) sponsor,
    exists(select 1 from public.anticheat_events e
      where e.actor_user_id in(c.src,c.dst) and e.counterparty_user_id in(c.src,c.dst)
        and e.actor_user_id<>e.counterparty_user_id
        and e.event_type in ('network_identity_shared','trade_shared_network_identity')
        and e.occurred_at>=p_as_of-interval '30 days' and e.occurred_at<p_as_of) network
  ) l
  where (l.network or l.device or l.sponsor)
    and not public.anticheat_account_exempt(c.src) and not public.anticheat_account_exempt(c.dst)
    and not exists(select 1 from auth.users u where u.id in(c.src,c.dst)
      and (to_jsonb(u)->>'banned_until')::timestamptz>p_as_of)
), moves as materialized (
  select d.* from directions d join linked using(src,dst)
), instances as materialized (
  select m.src,m.dst,m.id,m.stamp,i.outbound,i.cid,u.card_id,u.rarity::text rarity,u.is_shiny,u.is_evolved,
    coalesce(p.original_owner_id=m.src and p.recorded_at between m.stamp-interval '24 hours' and m.stamp,false) fast
  from moves m cross join lateral (
    select unnest(m.sent) cid,true outbound union all select unnest(m.received),false
  ) i left join public.user_cards u on u.id=i.cid
  left join public.regular_pack_opening_cards p on p.card_instance_id=i.cid
), prices as materialized (
  -- Only comparable sales by other players. No quote for thin markets.
  select v.*,s.price from (
    select distinct src,dst,card_id,rarity,is_shiny,is_evolved from instances where card_id is not null
  ) v cross join lateral (
    select percentile_disc(0.5) within group(order by a.current_price) price
    from public.auctions a where a.status='sold' and not a.is_mystery and not a.is_black_market
      and a.ends_at>=p_as_of-interval '30 days' and a.ends_at<p_as_of
      and a.card_snapshot->>'id'=v.card_id::text and a.card_snapshot->>'rarity'=v.rarity
      and coalesce(a.card_snapshot->>'shiny','false')=v.is_shiny::text
      and coalesce(a.card_snapshot->>'isEvolved','false')=v.is_evolved::text
      and a.buyer_id not in(v.src,v.dst) and a.seller_id not in(v.src,v.dst)
    having count(*)>=5 and count(distinct a.buyer_id)>=3 and count(distinct a.seller_id)>=3
  ) s
), values_by_trade as (
  select i.src,i.dst,i.id,
    sum(p.price) filter(where outbound) sent_price,sum(p.price) filter(where not outbound) return_price,
    count(*) filter(where p.price is null) missing,count(*) filter(where outbound and fast) fast_cards,
    sum(case i.rarity when 'C' then 1 when 'R' then 2 when 'SR' then 4 when 'SSR' then 8 when 'LR' then 15 end)
      filter(where outbound) sent_weight,
    sum(case i.rarity when 'C' then 1 when 'R' then 2 when 'SR' then 4 when 'SSR' then 8 when 'LR' then 15 end)
      filter(where not outbound) return_weight
  from instances i left join prices p using(src,dst,card_id,rarity,is_shiny,is_evolved)
  group by i.src,i.dst,i.id
), valued as (
  select m.*,m.paid+coalesce(v.sent_price,0) gross,m.returned+coalesce(v.return_price,0) compensation,
    coalesce(v.missing,0) missing,coalesce(v.fast_cards,0) fast_cards,
    coalesce(v.sent_weight,0) sent_weight,coalesce(v.return_weight,0) return_weight,
    exists(select 1 from public.anticheat_events e where e.event_type='trade_shared_network_identity'
      and e.subject_id=m.id and e.occurred_at<p_as_of) shared
  from moves m left join values_by_trade v using(src,dst,id)
), marked as (
  select *,case
    when cardinality(sent)=0 and paid=0 then false
    when cardinality(received)=0 and returned=0 then true
    when missing=0 then gross>=5*compensation
    -- Sparse market. A quantity or rarity discrepancy can only trigger observation.
    else paid>=5::bigint*returned and (cardinality(sent)>=5*cardinality(received)
      or sent_weight>=5*return_weight and sent_weight>0 or paid>0 and returned=0)
    end tilted
  from valued
), sums as (
  select src,dst,count(*) filter(where tilted) hits,
    count(distinct (stamp at time zone 'Europe/Paris')::date) filter(where tilted) days,
    count(*) filter(where tilted and shared) shared_hits,
    sum(cardinality(sent)) filter(where tilted) tilted_cards,sum(paid) filter(where tilted) tilted_karas,
    sum(fast_cards) fast,sum(missing) missing,sum(gross) gross,sum(compensation) compensation,
    sum(sent_weight) sent_weight,sum(return_weight) return_weight,
    (array_agg(id order by stamp desc,id) filter(where tilted))[1:10] samples
  from marked group by src,dst
), findings as (
  select l.*,s.hits,s.days,s.shared_hits,s.fast,s.missing,s.gross,s.compensation,s.samples,
    l.trades*5>=l.total*4 concentrated,l.cards>=10 and s.fast*10>=l.cards*7 rapid,
    exists(select 1 from public.auctions a where a.status='sold'
      and a.ends_at>=p_as_of-interval '30 days' and a.ends_at<p_as_of
      and ((a.buyer_id=l.src and a.seller_id=l.dst) or (a.seller_id=l.src and a.buyer_id=l.dst))) market,
    (l.back_cards=0 and l.back_karas=0 or s.missing=0) reliable
  from linked l join sums s using(src,dst)
  where s.hits>=5 and s.days>=3 and (s.tilted_cards>=50 or s.tilted_karas>=10000)
    and case when s.missing=0 then s.gross>=5*s.compensation
      else l.karas>=5*l.back_karas and (l.cards>=5*l.back_cards or s.sent_weight>=5*s.return_weight and s.sent_weight>0
        or l.karas>=10000 and l.back_cards>0) end
)
select src,dst,
  case when reliable and not market and (device or shared_hits>=3) and (concentrated or rapid)
    then case when hits>=10 and (sponsor or device or concentrated and rapid) then 'VERY_HIGH' else 'HIGH' end
    else 'WATCH' end,
  jsonb_build_object('trades',trades,'allTrades',total,'hits',hits,'days',days,'sharedHits',shared_hits,
    'cards',cards,'karas',karas,'backCards',back_cards,'backKaras',back_karas,'fastCards',fast,
    'missingPrices',missing,'gross',case when missing=0 then gross end,
    'compensation',case when missing=0 then compensation end,'market',market,'concentrated',concentrated,
    'rapid',rapid,'sponsor',sponsor,'network',network,'device',device,'tradeIds',samples)
from findings
$report$;

-- An acceptance only marks the two players dirty. Rebuild all their outgoing
-- relations together since a new partner also changes the concentration.
create function public.queue_anticheat_pair()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.anticheat_pair_queue(user_id,due_at)
    select id,clock_timestamp() from unnest(array[new.from_user,new.to_user]) id
    where id is not null order by id
    on conflict(user_id) do update set due_at=excluded.due_at;
  return new;
end;
$$;
create trigger queue_anticheat_pair after update of status on public.trade_offers
  for each row when (new.status='accepted' and old.status is distinct from new.status)
  execute function public.queue_anticheat_pair();

insert into public.anticheat_pair_queue(user_id,due_at)
  select distinct id,now() from (
    select unnest(array[from_user,to_user]) id from public.trade_offers
    where status='accepted' and updated_at>=now()-interval '30 days'
  ) batch where id is not null on conflict do nothing;

create function public.refresh_anticheat_pairs()
returns integer language plpgsql set search_path='' as $$
declare
  batch uuid[];
  stamp timestamptz:=clock_timestamp();
begin
  if not pg_try_advisory_xact_lock(hashtext('anticheat_pair_flows')) then return 0; end if;
  select array_agg(user_id) into batch from (
    select user_id from public.anticheat_pair_queue where due_at<=stamp
    order by due_at,user_id limit 40
  ) due;
  if batch is null then return 0; end if;
  delete from public.anticheat_pair_flows where donor=any(batch);
  insert into public.anticheat_pair_flows(donor,beneficiary,decision,evidence,evaluated_at)
    select donor,beneficiary,decision,evidence,stamp from public.anticheat_pair_report(batch,stamp);

  -- Revisit rolling windows once a day. Never consume a concurrent acceptance.
  delete from public.anticheat_pair_queue q where q.user_id=any(batch) and q.due_at<=stamp
    and not exists(select 1 from public.trade_offers t where t.status='accepted'
      and q.user_id in(t.from_user,t.to_user) and t.updated_at>=stamp-interval '30 days');
  update public.anticheat_pair_queue set due_at=stamp+interval '1 day'
    where user_id=any(batch) and due_at<=stamp;
  return cardinality(batch);
end;
$$;

-- HIGH only pauses another gift in the same direction. VERY_HIGH also
-- covers an extreme cash imbalance with a token payment and no cards in return.
-- It never infers who owns an account, revokes a card or bans either player.
create function public.anticheat_pair_hold(p_offer public.trade_offers)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.anticheat_pair_flows f
    where (f.donor,f.beneficiary) in ((p_offer.from_user,p_offer.to_user),(p_offer.to_user,p_offer.from_user))
      and f.decision in ('HIGH','VERY_HIGH') and f.evaluated_at>now()-interval '25 hours'
      and case when f.donor=p_offer.from_user
        then cardinality(p_offer.requested_card_ids)=0 and
          (p_offer.requested_karas=0 or (f.decision='VERY_HIGH' and p_offer.offered_karas>=1000
            and p_offer.offered_karas>=5::bigint*p_offer.requested_karas))
        else cardinality(p_offer.offered_card_ids)=0 and
          (p_offer.offered_karas=0 or (f.decision='VERY_HIGH' and p_offer.requested_karas>=1000
            and p_offer.requested_karas>=5::bigint*p_offer.offered_karas)) end
      and not public.anticheat_account_exempt(f.donor)
      and not public.anticheat_account_exempt(f.beneficiary)
      and not exists(select 1 from public.anticheat_pair_queue q
        where q.user_id=f.donor and q.due_at<=now())
      and not exists(select 1 from public.auctions a where a.status='sold'
        and a.ends_at>=f.evaluated_at and a.ends_at<=now()
        and (a.buyer_id,a.seller_id) in ((f.donor,f.beneficiary),(f.beneficiary,f.donor)))
  )
$$;

-- Keep the existing shared-connection sanctions and manual releases first.
-- Tag this rule separately so expiry never touches another type of hold.
do $patch$
declare
  original text:=pg_get_functiondef('public.anticheat_settle_trade(public.trade_offers,uuid)'::regprocedure);
  updated text;
begin
  updated:=replace(original,'    and public.anticheat_trade_needs_review(p_offer)) then',
    '    and (public.anticheat_trade_needs_review(p_offer) or (
      public.anticheat_runtime_flag_enabled(''pair_flow_holds'')
      and public.anticheat_runtime_flag_enabled(''quarantine_auto_release'')
      and public.anticheat_pair_hold(p_offer)))) then');
  if updated=original then raise exception 'PAIR_FLOW_ADMISSION_DRIFT'; end if;
  original:=updated;
  updated:=replace(original,'else ''SHARED_NETWORK_BROWSER_ONE_WAY_TRANSFER'' end]',
    'when public.anticheat_trade_needs_review(p_offer) then ''SHARED_NETWORK_BROWSER_ONE_WAY_TRANSFER''
      else ''REPEATED_PAIR_FLOW'' end]');
  if updated=original then raise exception 'PAIR_FLOW_REASON_DRIFT'; end if;
  execute updated;
  original:=pg_get_functiondef('public.expire_active_trade_quarantines()'::regprocedure);
  updated:=replace(original,'and entry.expires_at<=now()',
    'and entry.reason_codes<>array[''REPEATED_PAIR_FLOW''] and entry.expires_at<=now()');
  if updated=original then raise exception 'PAIR_FLOW_EXPIRY_DRIFT'; end if;
  execute updated;
end;
$patch$;

-- Never settle a stale offer without fresh consent. Expire the reservation and
-- notify both players through the normal resolver. A later offer is evaluated anew.
create function public.expire_anticheat_pair_holds()
returns integer language plpgsql set search_path='' as $$
declare
  item record;
  handled integer:=0;
begin
  if public.anticheat_runtime_flag_enabled('automatic_decisions_paused')
    or not public.anticheat_runtime_flag_enabled('quarantine_auto_release') then return 0; end if;
  for item in
    select q.id,q.version,t as offer from public.anticheat_quarantines q
    join public.trade_offers t on t.id=q.subject_id
    where q.subject_type='trade' and q.reason_codes=array['REPEATED_PAIR_FLOW']
      and q.status='AWAITING_REVIEW' and t.status='quarantined' and q.expires_at<=now()
    order by q.expires_at,q.id limit 25 for update of t,q skip locked
  loop
    perform public.resolve_trade_quarantine(item.id,item.version,'expire',
      case when public.anticheat_pair_hold(item.offer) then 'PAIR_FLOW_PERSISTS' else 'PAIR_FLOW_EXPIRED' end,null);
    handled:=handled+1;
  end loop;
  return handled;
end;
$$;
revoke all on function public.anticheat_pair_report(uuid[],timestamptz),public.queue_anticheat_pair(),
  public.refresh_anticheat_pairs(),public.anticheat_pair_hold(public.trade_offers),
  public.expire_anticheat_pair_holds() from public,anon,authenticated,service_role;

-- Expose only aggregate, directional signals on the existing admin-only page.
do $admin$
declare
  original text:=pg_get_functiondef('public.admin_list_anticheat_related_accounts(uuid,text,text,integer,integer)'::regprocedure);
  updated text;
begin
  updated:=replace(original,'''sharedNetwork'',network_last_seen is not null',
    $dto$'pairFlows',coalesce((select jsonb_agg(jsonb_build_object(
      'toSubject',f.beneficiary=p_subject_user_id,'level',f.decision,
      'hits',f.evidence->'hits','days',f.evidence->'days'))
      from public.anticheat_pair_flows f
      where (f.donor,f.beneficiary) in ((page.user_id,p_subject_user_id),(p_subject_user_id,page.user_id))
        and f.evaluated_at>now()-interval '25 hours'
        and not public.anticheat_account_exempt(f.donor)
        and not public.anticheat_account_exempt(f.beneficiary)), '[]'::jsonb),
    'sharedNetwork',network_last_seen is not null$dto$);
  if updated=original then raise exception 'PAIR_FLOW_ADMIN_DRIFT'; end if;
  execute updated;
end;
$admin$;

select cron.schedule('anticheat-refresh-pairs','*/5 * * * *','select public.refresh_anticheat_pairs()');
select cron.schedule('anticheat-expire-pair-holds','*/5 * * * *','select public.expire_anticheat_pair_holds()');
commit;

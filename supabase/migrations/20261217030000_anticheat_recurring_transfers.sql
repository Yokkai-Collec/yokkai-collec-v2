begin;
set local lock_timeout='5s';

-- Only the operator can enable enforcement. Observation always precedes a debit.
create table public.anticheat_transfer_policy (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default true,
  enforce_since timestamptz
);
insert into public.anticheat_transfer_policy default values;
create table public.anticheat_transfer_watch (
  beneficiary uuid primary key,
  case_id uuid not null unique default gen_random_uuid(),
  sources uuid[] not null,
  evidence jsonb not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  alert_event bigint,
  applied_at timestamptz,
  dismissed boolean not null default false,
  last_error text
);
alter table public.anticheat_transfer_policy enable row level security;
alter table public.anticheat_transfer_watch enable row level security;
revoke all on public.anticheat_transfer_policy,public.anticheat_transfer_watch from public,anon,authenticated,service_role;

-- Collapse overlapping small networks before counting trades. Never infer a
-- direction from the proposer alone. A bilateral trade vetoes this policy.
create function public.anticheat_recurring_transfers()
returns table(beneficiary uuid,sources uuid[],proof jsonb)
language sql stable set search_path='' as $$
  with networks as materialized (
    select n.network_identity,array_agg(n.user_id) members
    from public.anticheat_network_observations n
    where n.last_seen_at>=now()-interval '7 days'
    group by n.network_identity having count(*) between 3 and 10
  ), pairs as (
    select a.src,b.dst,count(*) shared
    from networks n cross join lateral unnest(n.members) a(src) cross join lateral unnest(n.members) b(dst)
    where a.src<>b.dst
    group by a.src,b.dst having count(*)>=2
      and not bool_or(exists(select from public.anticheat_network_clusters c join public.anticheat_farm_reviews r on r.cluster_id=c.id
                     where c.network_identity=n.network_identity and r.decision='DISMISSED'))
  ), flows as (
    select p.*,t.id,t.created_at,t.updated_at,
      case when t.from_user=src then offered_card_ids else requested_card_ids end sent,
      case when t.from_user=src then requested_card_ids else offered_card_ids end received,
      case when t.from_user=src then offered_karas else requested_karas end paid,
      case when t.from_user=src then requested_karas else offered_karas end returned
    from pairs p join public.trade_offers t on ((t.from_user=src and t.to_user=dst) or (t.from_user=dst and t.to_user=src))
    where t.status='accepted' and t.updated_at between now()-interval '45 days' and now()
  ), stats as (
    select src,dst,shared,count(*) filter(where incoming) gifts,
      count(distinct (updated_at at time zone 'UTC')::date) filter(where incoming) days,
      count(*) filter(where incoming and updated_at between created_at and created_at+interval '60 seconds') fast,
      sum(cardinality(sent)) cards,sum(cardinality(received)) back,sum(paid) karas,
      max(updated_at) filter(where incoming) latest,
      array_agg(id order by id) filter(where incoming) trades
    from (select *,cardinality(sent)>0 or paid>0 incoming from flows) f
    group by src,dst,shared
    having bool_and(returned=0 and (not incoming or cardinality(received)=0))
      and count(*) filter(where incoming)*10>=count(*)*9
      and sum(cardinality(received))*10<=sum(cardinality(sent))
  ), strong as (
    select s.*,speed.pack_days,rarities.lr_in,rarities.lr_out,rarities.premium_in,rarities.premium_out
    from stats s
    join auth.users u on u.id=s.src join auth.users v on v.id=s.dst
    cross join lateral (
      select count(distinct (f.updated_at at time zone 'UTC')::date) pack_days
      from flows f cross join lateral unnest(f.sent) i(id)
      join public.regular_pack_opening_cards oc on oc.card_instance_id=i.id and oc.original_owner_id=s.src
      join public.regular_pack_openings o on o.id=oc.pack_opening_id and o.opened_by=s.src and o.source='timed'
      where f.src=s.src and f.dst=s.dst and f.updated_at between o.opened_at and o.opened_at+interval '10 minutes'
    ) speed
    -- A small number of expensive returns can balance many common cards.
    -- Count distinct copies per direction and fail closed for unknown returns.
    cross join lateral (
      select count(distinct id) filter(where inbound and rarity='LR') lr_in,
        count(distinct id) filter(where not inbound and rarity='LR') lr_out,
        count(distinct id) filter(where inbound and rarity in ('LR','SSR')) premium_in,
        count(distinct id) filter(where not inbound and rarity in ('LR','SSR')) premium_out,
        bool_and(inbound or coalesce(rarity in ('LR','SSR','SR','R','C'),false)) known
      from (
        select i.id,i.id=any(f.sent) inbound,coalesce(c.rarity::text,(
          select v->>'rarity' from jsonb_array_elements(coalesce(t.offered_cards_snapshot,'[]')||
            coalesce(t.requested_cards_snapshot,'[]')) v where v->>'instanceId'=i.id::text limit 1
        )) rarity
        from flows f join public.trade_offers t on t.id=f.id
        cross join lateral unnest(f.sent||f.received) i(id)
        left join public.user_cards c on c.id=i.id
        where f.src=s.src and f.dst=s.dst
      ) leg
    ) rarities
    where rarities.known and rarities.lr_in>=4*rarities.lr_out and rarities.premium_in>=4*rarities.premium_out
      and s.gifts>=20 and s.days>=10 and s.cards>=30 and s.karas>=10000
      and s.fast*5>=s.gifts*4 and speed.pack_days>=5 and s.latest>=now()-interval '72 hours'
      and (to_jsonb(u)->>'created_at')::timestamptz>(to_jsonb(v)->>'created_at')::timestamptz
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
      and coalesce((to_jsonb(v)->>'banned_until')::timestamptz,'-infinity')<=now()
      and not public.anticheat_account_exempt(s.src) and not public.anticheat_account_exempt(s.dst)
      and not exists(select from public.anticheat_smurf_sanctions r where r.smurf_user_id=s.src)
      and not exists(select from public.anticheat_farm_bans r where r.user_id=s.src)
      and not exists(select from unnest(s.trades) x(id) where not public.anticheat_deleted_transfer_available('trade',x.id))
      and not exists(select from public.auctions a where a.status='sold' and a.ends_at>=now()-interval '45 days'
                     and a.seller_id=s.src and a.buyer_id=s.dst)
  ), unique_target as (
    select *,count(*) over(partition by src) targets from strong
  ), candidates as (
    select dst,array_agg(src order by src) donors,jsonb_agg(to_jsonb(s)-'targets' order by src) evidence
    from unique_target s where targets=1 group by dst having count(*) between 2 and 6
  )
  select dst,donors,evidence from candidates c
  where exists(select from networks n where n.members @> (c.donors||c.dst))
    and not exists(select from candidates other where other.dst=any(c.donors) or c.dst=any(other.donors))
$$;
revoke all on function public.anticheat_recurring_transfers() from public,anon,authenticated,service_role;

-- Extend the existing French formatter without changing its other routes.
do $routing$
declare f text; patched text;
begin
  f:=pg_get_functiondef('public.format_anticheat_discord_alert()'::regprocedure);
  patched:=replace(f,'elsif category=''FARM_CONFIRMED'' then',$branch$
    elsif category in ('TRANSFER_WATCH','TRANSFER_APPLIED','TRANSFER_BLOCKED') then
      subject_title:=case category when 'TRANSFER_APPLIED' then 'Transferts répétés · sanctions appliquées'
        when 'TRANSFER_BLOCKED' then 'Transferts répétés · intervention requise'
        else 'Transferts répétés · surveillance' end;
      summary:=case category when 'TRANSFER_APPLIED' then format(
          '%s comptes bannis · bénéficiaire averti · %s cartes et %s Karas retirés.',
          jsonb_array_length(e.metadata->'sources'),e.metadata->>'cards',e.metadata->>'karas')
        when 'TRANSFER_BLOCKED' then 'Opération annulée intégralement. Vérifier les actifs et les engagements en cours.'
        else 'Dossier en observation. Aucune sanction à ce stade. Vérifier les éventuelles contreparties.' end;
      select string_agg(public.anticheat_discord_profile(x::uuid),', ' order by x) into accounts
        from jsonb_array_elements_text(e.metadata->'sources') x;
      fields:=jsonb_build_array(
        jsonb_build_object('name','Bénéficiaire','value',public.anticheat_discord_profile(e.actor_user_id)),
        jsonb_build_object('name','Sources','value',accounts),
        jsonb_build_object('name','Flux sur 45 jours','value',format('%s dons · %s cartes · %s Karas',
          e.metadata->>'gifts',e.metadata->>'sent',e.metadata->>'paid')),
        jsonb_build_object('name','Dossier','value',e.subject_id::text));
    elsif category='FARM_CONFIRMED' then
$branch$);
  if patched=f then raise exception 'UNKNOWN_ALERT_FORMATTER';end if;
  execute patched;
end $routing$;

create function public.anticheat_transfer_alert(w public.anticheat_transfer_watch,kind text,
  cards integer default 0, karas integer default 0)
returns bigint language plpgsql set search_path='' as $$
declare ref bigint;
begin
  insert into public.anticheat_events(event_type,actor_user_id,subject_id,metadata)
    select 'anticheat_operational_alert',w.beneficiary,w.case_id,jsonb_build_object(
      'category',kind,'sources',w.sources,'cards',cards,'karas',karas,
      'gifts',sum((v->>'gifts')::int),'sent',sum((v->>'cards')::int),'paid',sum((v->>'karas')::bigint))
    from jsonb_array_elements(w.evidence) v
    on conflict do nothing returning id into ref;
  if ref is not null then
    insert into public.anticheat_discord_outbox(event_id,payload) values(ref,'{}');
  end if;
  return ref;
end $$;
revoke all on function public.anticheat_transfer_alert(public.anticheat_transfer_watch,text,integer,integer)
  from public,anon,authenticated,service_role;

create function public.apply_anticheat_recurring_transfers(p_case uuid)
returns void language plpgsql set search_path='' as $$
declare
  w public.anticheat_transfer_watch%rowtype;
  delivered timestamptz; since_at timestamptz; subject uuid; src uuid; eligible uuid[]; scarce uuid[];
  item jsonb; trades uuid[]; portion int; remaining int; charged int:=0; removed int:=0;
  before_k int; warning uuid:=gen_random_uuid(); receipt uuid; receipts uuid[]:='{}';
  stock uuid[]:='{}'; copies uuid[]:='{}'; breakdown text; captured jsonb;
begin
  select * into strict w from public.anticheat_transfer_watch where case_id=p_case and applied_at is null for update;
  select enforce_since into since_at from public.anticheat_transfer_policy where enabled for share;
  select dispatched_at into delivered from public.anticheat_discord_outbox where event_id=w.alert_event;
  if w.dismissed or since_at is null or since_at>now() or not public.anticheat_runtime_flag_enabled('discord_alerts_v2')
    or public.anticheat_runtime_flag_enabled('automatic_decisions_paused')
    or not exists(select from public.anticheat_discord_config where id)
    or delivered is null or delivered>now()-interval '24 hours'
    or exists(select from jsonb_array_elements(w.evidence) v
        where (v->>'latest')::timestamptz<=greatest(w.first_seen,since_at,delivered)) then return;end if;

  for subject in select unnest(w.sources||w.beneficiary) order by 1 loop
    perform pg_advisory_xact_lock(hashtextextended('account-deletion:'||subject,0));
    perform 1 from auth.users where id=subject for update;
    perform 1 from public.user_profiles where user_id=subject for update;
  end loop;
  if not exists(select from public.anticheat_recurring_transfers() d
      where d.beneficiary=w.beneficiary and d.sources=w.sources and d.proof=w.evidence)
    then return;end if;
  if exists(select from public.auctions where status='active'
         and (seller_id=any(w.sources) or buyer_id=any(w.sources)))
    or exists(select from public.trade_offers where status in('pending','quarantined')
         and (from_user=any(w.sources) or to_user=any(w.sources)))
    or not exists(select from public.black_market_config where singleton and enabled)
    then raise exception 'OPEN_COMMITMENT_OR_DISABLED_STOCK';end if;

  select karas_balance into strict before_k from public.user_profiles where user_id=w.beneficiary;
  select greatest(0,before_k-coalesce(sum(amount),0)) into remaining
    from public.anticheat_trade_kara_holds where user_id=w.beneficiary;
  for item in select * from jsonb_array_elements(w.evidence) loop
    src:=(item->>'src')::uuid;
    trades:=array(select x::uuid from jsonb_array_elements_text(item->'trades') x);
    -- Only originals still held. Exclude round trips, reacquisitions and prior claims.
    with inbound as (
      select distinct unnest(case when t.from_user=src then offered_card_ids else requested_card_ids end) iid
      from public.trade_offers t where t.id=any(trades)
    ), held as (
      select c.* from public.user_cards c join inbound i on i.iid=c.id
      where c.user_id=w.beneficiary and not c.is_evolved
        and not exists(select from public.trade_offers t where t.status='accepted' and
          ((t.from_user=w.beneficiary and c.id=any(t.offered_card_ids)) or
           (t.to_user=w.beneficiary and c.id=any(t.requested_card_ids))))
        and not exists(select from public.auctions a where a.card_instance_id=c.id
          and a.status='sold' and w.beneficiary in(a.seller_id,a.buyer_id))
        and not exists(select from public.regular_pack_opening_cards oc where oc.card_instance_id=c.id and oc.original_owner_id=w.beneficiary)
        and not exists(select from public.black_market_stock b where b.card_instance_id=c.id)
        and not exists(select from public.anticheat_asset_recoveries b where b.card_instance_id=c.id)
        and not exists(select from public.anticheat_smurf_sanctions r where c.id=any(r.recovered_card_ids))
        and not exists(select from public.anticheat_deleted_smurf_recoveries r where c.id=any(r.recovered_card_ids))
        and not exists(select from public.anticheat_deleted_account_sanctions r where (r.recovery->'cardIds') ? c.id::text)
      order by c.id for update of c
    )
    select coalesce(array_agg(id),'{}'),coalesce(array_agg(id) filter(where rarity in ('LR','SSR')),'{}'),
      jsonb_agg(to_jsonb(h)-'custom_image_url') into eligible,scarce,captured from held h;
    if eligible && copies or exists(select from unnest(eligible) i where cardinality(public.black_market_recovery_blocks(i))>0)
      then raise exception 'CONFLICTING_CARD';end if;
    copies:=copies||eligible;
    stock:=stock||scarce;
    portion:=least(remaining,(item->>'karas')::bigint);
    remaining:=remaining-portion;
    charged:=charged+portion;
    perform public.apply_account_ban_core(src,true,null);
    if not exists(select from auth.users where id=src and banned_until='infinity') then raise exception 'BAN_FAILED';end if;
    insert into public.anticheat_smurf_sanctions(smurf_user_id,primary_user_id,accepted_trade_ids,
      recovered_card_ids,recovered_trade_karas,recovered_karas,note,evidence,history,recovery_snapshot)
    values(src,w.beneficiary,trades,eligible,portion,portion,'Transferts répétés · contrôle automatique v1',
      jsonb_build_object('caseId',p_case,'warningId',warning,'proof',item),jsonb_build_object('tradeIds',trades),
      jsonb_build_object('cardIds',eligible,'cards',cardinality(eligible),'karas',portion,'tradeKaras',portion,
        'saleKaras',0,'copies',captured)) returning id into receipt;
    receipts:=array_append(receipts,receipt);
    insert into public.admin_audit_logs(action,metadata) values('anticheat.smurf_sanction',
      jsonb_build_object('automatic',true,'caseId',p_case,'receipt_id',receipt,'smurf_user_id',src,
        'primary_user_id',w.beneficiary,'recovered_card_ids',eligible,'recovered_karas',portion));
  end loop;

  removed:=cardinality(copies);
  if charged>0 then
    if public.debit_karas(w.beneficiary,charged) is distinct from before_k-charged
      then raise exception 'BAD_DEBIT'; end if;
  end if;
  select format('%s LR · %s SSR · %s SR · %s R · %s C',
    count(*) filter(where rarity='LR'),count(*) filter(where rarity='SSR'),count(*) filter(where rarity='SR'),
    count(*) filter(where rarity='R'),count(*) filter(where rarity='C')) into breakdown
    from public.user_cards where id=any(copies) and user_id=w.beneficiary;
  insert into public.black_market_stock(card_instance_id,source_user_id,card_id,rarity,is_shiny,is_evolved)
    select id,user_id,card_id,rarity,is_shiny,is_evolved from public.user_cards
    where user_id=w.beneficiary and id=any(stock);
  if (select count(*) from public.black_market_stock where card_instance_id=any(stock))<>cardinality(stock)
    then raise exception 'BAD_STOCK';end if;
  perform public.black_market_detach_copies(copies);
  if exists(select from public.user_cards where id=any(copies)) then raise exception 'BAD_REMOVAL';end if;
  insert into public.admin_audit_logs(action,metadata) values('black_market.recover',
    jsonb_build_object('automatic',true,'caseId',p_case,'cardIds',stock,'sourceUserId',w.beneficiary,
      'receipts',receipts,'balanceBefore',before_k,'balanceAfter',before_k-charged));
  insert into public.player_warnings(id,user_id,reason) values(warning,w.beneficiary,
    format(E'Des transferts abusifs au bénéfice de ton compte ont été détectés.\n\nRetrait de %s cartes et %s Karas\n%s\n\nPour contester cette décision, ouvre un ticket sur le Discord de Yokkai.\nyokkai-collec.com/discord',removed,charged,breakdown));
  -- One aggregate warning replaces only notices generated in this transaction.
  delete from public.anticheat_asset_recovery_notices where receipt_kind='active'
    and receipt_id=any(receipts) and user_id=w.beneficiary and notification_seen_at is null;
  perform public.anticheat_transfer_alert(w,'TRANSFER_APPLIED',removed,charged);
  update public.anticheat_transfer_watch set applied_at=now(),last_error=null where case_id=p_case;
end $$;
revoke all on function public.apply_anticheat_recurring_transfers(uuid) from public,anon,authenticated,service_role;

create function public.run_anticheat_recurring_transfers()
returns void language plpgsql set search_path='' as $$
declare d record; w public.anticheat_transfer_watch%rowtype;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('recurring-transfers',0))
    or not exists(select from public.anticheat_transfer_policy where enabled)
    or public.anticheat_runtime_flag_enabled('automatic_decisions_paused') then return;end if;
  delete from public.anticheat_transfer_watch where last_seen<now()-interval '45 days';
  for d in select * from public.anticheat_recurring_transfers() order by beneficiary loop
    select * into w from public.anticheat_transfer_watch where beneficiary=d.beneficiary for update;
    if found and (w.applied_at is not null or w.dismissed) then continue;end if;
    if not found or w.sources<>d.sources or w.last_seen<now()-interval '3 hours' then
      delete from public.anticheat_transfer_watch where beneficiary=d.beneficiary;
      insert into public.anticheat_transfer_watch(beneficiary,sources,evidence)
        values(d.beneficiary,d.sources,d.proof) returning * into w;
    else
      update public.anticheat_transfer_watch set evidence=d.proof,last_seen=now()
        where case_id=w.case_id returning * into w;
    end if;
    if not public.anticheat_runtime_flag_enabled('discord_alerts_v2') then continue;end if;
    if w.alert_event is null then
      update public.anticheat_transfer_watch set alert_event=public.anticheat_transfer_alert(w,'TRANSFER_WATCH')
        where case_id=w.case_id;
    else
      begin
        perform public.apply_anticheat_recurring_transfers(w.case_id);
      exception when others then
        update public.anticheat_transfer_watch set last_error=sqlstate where case_id=w.case_id;
        perform public.anticheat_transfer_alert(w,'TRANSFER_BLOCKED');
      end;
    end if;
  end loop;
end $$;
revoke all on function public.run_anticheat_recurring_transfers() from public,anon,authenticated,service_role;
select cron.schedule('anticheat-recurring-transfers','17 * * * *','select public.run_anticheat_recurring_transfers();');
commit;

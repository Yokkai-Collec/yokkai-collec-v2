begin;
set local lock_timeout='5s';

-- Private read-only detector. Network observations are not per-request IPs.
create function public.anticheat_pack_sync_candidates()
returns table(player_a uuid,player_b uuid,regular_and_decision bigint,
  decision_count bigint,closest_ms numeric,first_hit timestamptz,last_hit timestamptz)
language sql stable set search_path='' as $$
  with recent as materialized (
    select network_identity,user_id
    from public.anticheat_network_observations
    where last_seen_at between now()-interval '24 hours' and now()
  ), shared as materialized (
    select r.* from recent r
    join (select network_identity from recent group by 1 having count(*)>1) s using(network_identity)
  ), players as materialized (
    select u.user_id from (select distinct user_id from shared) u
    join public.user_profiles p using(user_id)
    where not public.anticheat_account_exempt(u.user_id)
  ), batches as (
    -- Read each player's indexed history once, even on multiple networks.
    -- Keep a margin so a batch crossing the window boundary isn't split.
    select p.user_id, 'regular' kind, b.started
    from players p cross join lateral (
      select min(o.opened_at) started
      from public.regular_pack_openings o
      where o.opened_by=p.user_id and o.progress_transaction is not null
        and o.opened_at between now()-interval '24 hours 5 minutes' and now()
      group by o.progress_transaction
      having min(o.opened_at)>=now()-interval '24 hours'
    ) b
    union all
    select p.user_id,'decision',d.created_at
    from players p join public.decision_packs d on d.user_id=p.user_id
    where not d.is_compensation and d.created_at between now()-interval '24 hours' and now()
  ), activity as materialized (
    select s.network_identity,b.*,floor(extract(epoch from b.started))::bigint sec
    from batches b join shared s using(user_id)
  ), buckets as materialized (
    select a.*,a.sec+shift.n match_sec
    from activity a cross join generate_series(-1,1) shift(n)
  ), matches as (
    -- Join neighbouring second buckets, then check the exact timestamps.
    -- Canonical order and DISTINCT collapse multiple shared networks.
    select distinct a.user_id player_a,b.user_id player_b,a.kind,
      a.started ta,b.started tb,abs(extract(epoch from a.started-b.started)) gap
    from buckets a join activity b on b.sec=a.match_sec and b.network_identity=a.network_identity
      and b.kind=a.kind and b.user_id>a.user_id
      and b.started between a.started-interval '1 second' and a.started+interval '1 second'
  ), ranked as (
    select *,
      row_number() over(partition by player_a,player_b,kind,ta order by gap,tb) rank_a,
      row_number() over(partition by player_a,player_b,kind,tb order by gap,ta) rank_b
    from matches
  ), hits as (
    select player_a,player_b,kind,greatest(ta,tb) hit,gap
    from ranked where rank_a=1 and rank_b=1
  ), periods as (
    select *,min(hit) over pair first_hit,max(hit) over pair last_hit
    from hits window pair as (partition by player_a,player_b)
  )
  select player_a,player_b,count(*) regular_and_decision,
    count(*) filter(where kind='decision') decision_count,
    round(min(gap)*1000,1) closest_ms,first_hit,last_hit
  from periods group by player_a,player_b,first_hit,last_hit
  -- A middle observation at least ten minutes from each end proves three
  -- separate episodes. A burst of single openings cannot pass on its own.
  having bool_or(hit between first_hit+interval '10 minutes' and last_hit-interval '10 minutes')
    and last_hit>=now()-interval '1 hour'
$$;
revoke all on function public.anticheat_pack_sync_candidates() from public,anon,authenticated,service_role;

-- Store the existing deadline before consumption. For a full reserve, later
-- deadlines in the same lot are clamped, so use the first one plus N-1 steps.
-- An old row has no deadline and must never count as a fast reaction.
alter table public.regular_pack_openings add column timed_ready_at timestamptz;
do $timing$
declare f text; patched text;
begin
  f:=pg_get_functiondef('public.open_regular_pack_for_kind(boolean,integer)'::regprocedure);
  patched:=replace(f,'beneficiary_role,opened_at)','beneficiary_role,opened_at,timed_ready_at)');
  if patched=f then raise exception 'UNKNOWN_PACK_COLUMNS'; end if;
  f:=patched;
  patched:=replace(f,'reward_lot.beneficiary_role end,server_now);',
    'reward_lot.beneficiary_role end,server_now,case when source_name=''timed'' then deadline end);');
  if patched=f then raise exception 'UNKNOWN_PACK_TIMING'; end if;
  execute patched;
end $timing$;

create function public.anticheat_pack_automation_candidates()
returns table(player_a uuid,player_b uuid,details jsonb)
language sql stable set search_path='' as $$
  with batches as materialized (
    -- Parameterized lookup on (opened_by,opened_at). One observation per
    -- transaction. Mixed bonus/timed transactions are not timer samples.
    select p.user_id,b.*,
      extract(epoch from b.started-b.ready_at)-(b.qty-1)*p.regular_pack_interval_seconds delay_s
    from public.user_profiles p cross join lateral (
      select min(o.opened_at) started,count(*) qty,min(o.timed_ready_at) ready_at
      from public.regular_pack_openings o
      where o.opened_by=p.user_id and o.progress_transaction is not null
        and o.opened_at between now()-interval '24 hours 5 minutes' and now()
      group by o.progress_transaction
      having bool_and(o.source='timed') and min(o.opened_at)>=now()-interval '24 hours'
        and count(*) in (1,5,10)
    ) b
    where p.next_regular_pack_at>=now()-interval '2 hours'
      and not public.anticheat_account_exempt(p.user_id)
  ), steps as (
    select *,extract(epoch from started-lag(started) over w) gap_s,
      lag(qty) over w previous_qty
    from batches window w as (partition by user_id order by started)
  ), windows as (
    select *,
      -- Count ten consecutive intervals between identical-size batches.
      count(*) filter(where qty=previous_qty and gap_s>=120) over w comparable,
      max(gap_s) over w-min(gap_s) over w spread_s,
      count(delay_s) over w measured,
      count(*) filter(where delay_s between 0 and 1) over w instant,
      sum((gap_s>3900)::integer) over (partition by user_id order by started
        rows unbounded preceding) session_no
    from steps window w as (partition by user_id order by started rows 9 preceding)
  ), evidence as (
    select *,extract(epoch from started-min(started) over(partition by user_id,coalesce(session_no,0)))/3600 hours
    from windows
  ), solo as (
    select user_id, max(started) latest,
      min(spread_s) filter(where comparable=10 and spread_s<=2) spread,
      max(instant) filter(where measured=10 and instant>=9) fast,
      max(hours) filter(where hours>=20) duration
    from evidence where started>=now()-interval '1 hour' group by user_id
  ), buckets as materialized (
    select b.user_id,b.qty,b.started,floor(extract(epoch from b.started))::bigint+n sec
    from batches b cross join generate_series(-1,1) n
  ), matches as (
    select a.user_id player_a,b.user_id player_b,greatest(a.started,b.started) hit,
      abs(extract(epoch from a.started-b.started))*1000 gap_ms
    from buckets a join batches b on a.sec=floor(extract(epoch from b.started))::bigint
      and a.qty=b.qty and a.user_id<b.user_id
      and b.started between a.started-interval '250 ms' and a.started+interval '250 ms'
  ), spaced as (
    select *,hit-lag(hit) over(partition by player_a,player_b order by hit) since_previous
    from matches
  ), pairs as (
    select player_a,player_b,min(hit) first_hit,max(hit) last_hit,
      count(*) hits,min(gap_ms) closest
    from spaced where since_previous is null or since_previous>=interval '10 minutes'
    group by player_a,player_b
    having count(*)>=6 and max(hit)-min(hit)>=interval '2 hours'
      and max(hit)>=now()-interval '1 hour'
  )
  select user_id,null::uuid,jsonb_strip_nulls(jsonb_build_object(
    'category','PACK_AUTOMATION_REVIEW','lastHit',latest,
    'spreadSeconds',round(spread,3),'fastCount',fast,'continuousHours',round(duration,1),
    'reviewScore',case num_nonnulls(spread,fast,duration) when 3 then 100 when 2 then 85
      else case when fast is not null then 75 when spread is not null then 70 else 60 end end))
  from solo where num_nonnulls(spread,fast,duration)>0
  union all
  select player_a,player_b,jsonb_build_object('category','PACK_SYNC_REVIEW',
    'sharedNetwork',false,'reviewScore',85,'firstHit',first_hit,'lastHit',last_hit,
    'matches',hits,'closestMs',round(closest,1))
  from pairs p
  where not exists(
    select from public.anticheat_network_observations a
    join public.anticheat_network_observations b using(network_identity)
    where a.user_id=p.player_a and b.user_id=p.player_b
      and a.last_seen_at between now()-interval '24 hours' and now()
      and b.last_seen_at between now()-interval '24 hours' and now()
  )
$$;
revoke all on function public.anticheat_pack_automation_candidates() from public,anon,authenticated,service_role;

-- Preserve existing routing, profile escaping, disabled mentions and retries.
do $routing$
declare f text; patched text;
begin
  f:=pg_get_functiondef('public.format_anticheat_discord_alert()'::regprocedure);
  patched:=replace(f,'elsif category=''FARM_CONFIRMED'' then',$branch$
    elsif category='PACK_AUTOMATION_REVIEW' then
      subject_title:='Rythme d’ouverture à vérifier';
      summary:='Regular Packs sur 24 h. Indice de priorité pour revue humaine, sans sanction automatique.';
      fields:=jsonb_build_array(
        jsonb_build_object('name','Compte','value',public.anticheat_discord_profile(e.actor_user_id)),
        jsonb_build_object('name','Priorité de revue','value',(e.metadata->>'reviewScore')||'/100'),
        jsonb_build_object('name','Observations serveur','value',concat_ws(chr(10),
          case when e.metadata?'spreadSeconds' then format('10 intervalles de même cadence · écart entre le plus long et le plus court %s s',e.metadata->>'spreadSeconds') end,
          case when e.metadata?'fastCount' then format('%s lots sur 10 ouverts dans la seconde suivant leur disponibilité',e.metadata->>'fastCount') end,
          case when e.metadata?'continuousHours' then format('%s h entre les ouvertures extrêmes · aucune pause de plus de 65 min',e.metadata->>'continuousHours') end)),
        jsonb_build_object('name','Dernière ouverture (Paris)','value',
          to_char((e.metadata->>'lastHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')));
    elsif category='PACK_SYNC_REVIEW' then
      subject_title:='Ouvertures de packs synchronisées';
      summary:=case when (e.metadata->>'sharedNetwork')::boolean then 'Réseau commun observé sur 24 h.'
        else 'Aucun réseau commun observé sur 24 h.' end
        ||' Vérification humaine uniquement. Aucune sanction automatique.';
      fields:=jsonb_build_array(
        jsonb_build_object('name','Priorité de revue','value',(e.metadata->>'reviewScore')||'/100'),
        jsonb_build_object('name','Comptes','value',public.anticheat_discord_profile(e.actor_user_id)
          ||chr(10)||public.anticheat_discord_profile(e.counterparty_user_id)),
        jsonb_build_object('name','Coïncidences sur 24 h','value',
          case when (e.metadata->>'sharedNetwork')::boolean
            then format('%s à 1 s ou moins dont %s Decision Pack',e.metadata->>'matches',e.metadata->>'decisionCount')
            else format('%s lots de même taille à 250 ms ou moins',e.metadata->>'matches') end
          ||format(' · écart minimum %s ms',e.metadata->>'closestMs')),
        jsonb_build_object('name','Première et dernière coïncidence (Paris)','value',
          to_char((e.metadata->>'firstHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')
          ||' → '||to_char((e.metadata->>'lastHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')),
        jsonb_build_object('name','À vérifier','value',
          'Horaires serveur, un lot compte une fois. Le réseau au moment des clics est inconnu.'));
    elsif category='FARM_CONFIRMED' then
$branch$);
  if patched=f then raise exception 'UNKNOWN_ALERT_FORMATTER';end if;
  execute patched;
end $routing$;

-- One timestamp per player and priority. A weaker observation must never
-- renew a stronger one. No network identifiers, case or sanction records.
create table public.pack_review_priorities (
  player uuid not null references auth.users(id) on delete cascade,
  score integer not null check (score between 0 and 100),
  observed_at timestamptz not null,
  primary key (player,score)
);
alter table public.pack_review_priorities enable row level security;
revoke all on public.pack_review_priorities from public,anon,authenticated,service_role;

create function public.run_anticheat_pack_sync()
returns void language plpgsql set search_path='' as $$
declare signals jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('anticheat-pack-sync',0))
    then return; end if;

  delete from public.pack_review_priorities where observed_at<=now()-interval '24 hours';
  -- Evaluate both detectors just once, independently of notification settings.
  select jsonb_agg(s) into signals from (
    select p.player_a,p.player_b,jsonb_build_object('category','PACK_SYNC_REVIEW',
        'sharedNetwork',true,'reviewScore',70,'matches',p.regular_and_decision,
        'decisionCount',p.decision_count,'closestMs',p.closest_ms,'firstHit',p.first_hit,'lastHit',p.last_hit) details
    from public.anticheat_pack_sync_candidates() p
    union all
    select * from public.anticheat_pack_automation_candidates()
  ) s;
  if signals is null then return; end if;

  insert into public.pack_review_priorities as prior(player,score,observed_at)
  select u.player,(p.details->>'reviewScore')::integer,max((p.details->>'lastHit')::timestamptz)
  from jsonb_to_recordset(signals) p(player_a uuid,player_b uuid,details jsonb)
  cross join lateral (values (p.player_a),(p.player_b)) u(player)
  where u.player is not null
  group by 1,2
  on conflict(player,score) do update set observed_at=excluded.observed_at
    where prior.observed_at<excluded.observed_at;

  -- Isolate the alert and its outbox entry in one subtransaction. If queueing
  -- fails, the detector still commits and a later run can retry the alert.
  begin
    if not public.anticheat_runtime_flag_enabled('discord_alerts_v2')
      or not exists(select from public.anticheat_discord_config where id)
      then return; end if;
    with queued as (
      insert into public.anticheat_events(event_type,actor_user_id,counterparty_user_id,subject_id,metadata)
      select 'anticheat_operational_alert',p.player_a,p.player_b,gen_random_uuid(),p.details
      from jsonb_to_recordset(signals) p(player_a uuid,player_b uuid,details jsonb)
      where not exists (
        select from public.anticheat_events e where e.event_type='anticheat_operational_alert'
          and e.metadata->>'category'=p.details->>'category'
          and e.actor_user_id=p.player_a and e.counterparty_user_id is not distinct from p.player_b
          and e.occurred_at>=now()-interval '24 hours'
      )
      returning id
    )
    insert into public.anticheat_discord_outbox(event_id,payload) select id,'{}' from queued;
  exception when others then
    raise warning 'PACK_REVIEW_DISCORD_QUEUE_FAILED (SQLSTATE %)',sqlstate;
  end;
end $$;
revoke all on function public.run_anticheat_pack_sync() from public,anon,authenticated,service_role;
select cron.schedule('anticheat-pack-sync','8,23,38,53 * * * *','select public.run_anticheat_pack_sync();');

commit;

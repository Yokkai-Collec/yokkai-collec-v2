begin;
set local lock_timeout='5s';

create function public.anticheat_pack_pattern_candidates()
returns table(player_a uuid,player_b uuid,details jsonb)
language sql stable set search_path='' as $$
  -- Restrict the indexed week of history to players with a recent timed lot.
  -- Allow the earlier side of a pair to be up to a minute older.
  with active as materialized (
    select p.user_id
    from public.user_profiles p
    where p.next_regular_pack_at>=now()-interval '2 hours'
      and exists(
        select from public.regular_pack_openings o
        where o.opened_by=p.user_id and o.source='timed' and o.progress_transaction is not null
          and o.opened_at between now()-interval '61 minutes' and now()
      )
      and not public.anticheat_account_exempt(p.user_id)
  ), lots as materialized (
    select p.user_id,b.*
    from active p cross join lateral (
      select min(o.opened_at) started,count(*) qty
      from public.regular_pack_openings o
      where o.opened_by=p.user_id and o.progress_transaction is not null
        and o.opened_at between now()-interval '7 days 5 minutes' and now()
      group by o.progress_transaction
      having bool_and(o.source='timed') and count(*) in (1,5,10)
        and min(o.opened_at)>=now()-interval '7 days'
    ) b
  ), gaps as (
    select *,extract(epoch from started-lag(started) over w) gap_s,
      lag(qty) over w prev_qty
    from lots window w as (partition by user_id order by started,qty)
  ), runs as (
    select *,min(gap_s) over w lo,max(gap_s) over w hi,
      count(*) filter(where prev_qty=qty and gap_s between 120 and 3900) over w matching,
      count(*) filter(where gap_s>3900) over (
        partition by user_id order by started,qty rows unbounded preceding
      ) session_no
    from gaps window w as (partition by user_id order by started,qty rows 3 preceding)
  ), short_runs as materialized (
    select user_id,qty,started,session_no,lo,hi
    from runs where matching=4 and hi-lo<=2
  ), repeated as (
    -- Compare all eight gaps, not just their means. Two windows of one
    -- uninterrupted session (even across midnight) cannot confirm each other.
    select distinct on (a.user_id) a.user_id,a.qty,a.started latest,b.started previous,
      least(a.lo,b.lo) low_s,greatest(a.hi,b.hi) high_s
    from short_runs a join short_runs b using(user_id,qty)
    where a.started>=now()-interval '1 hour' and a.session_no>b.session_no
      and a.started-b.started>=interval '6 hours'
      and (a.started at time zone 'Europe/Paris')::date>(b.started at time zone 'Europe/Paris')::date
      and greatest(a.hi,b.hi)-least(a.lo,b.lo)<=2
    order by a.user_id,a.started desc,b.started desc
  ), day_lots as (
    select user_id,started,qty,count(*) over(partition by user_id) total
    from lots where started>=now()-interval '24 hours'
  ), nearby as (
    -- A time range bounds comparisons even if Postgres estimates a single
    -- active player and would choose a quadratic nested loop for a self-join.
    select d.*,array_agg(d) over (
      partition by qty order by started
      range between interval '60 seconds' preceding and interval '60 seconds' following
    ) neighbours
    from day_lots d where total>=10
  ), matches as (
    select a.user_id player_a,b.user_id player_b,a.started ta,b.started tb,
      greatest(a.total,b.total) volume,abs(extract(epoch from a.started-b.started)) gap_s
    from nearby a cross join lateral unnest(a.neighbours)
      b(user_id uuid,started timestamptz,qty bigint,total bigint)
    where a.user_id<b.user_id
  ), ranked as (
    select *,
      row_number() over(partition by player_a,player_b,ta order by gap_s,tb) rank_a,
      row_number() over(partition by player_a,player_b,tb order by gap_s,ta) rank_b
    from matches
  ), hits as (
    -- Mutual nearest neighbours only. Count a burst once, even if a player
    -- splits a reserve into multiple transactions.
    select *,greatest(ta,tb) hit,
      lag(greatest(ta,tb)) over(partition by player_a,player_b order by greatest(ta,tb)) prior
    from ranked where rank_a=1 and rank_b=1
  ), pairs as (
    select player_a,player_b,min(hit) first_hit,max(hit) last_hit,
      count(*) matches,count(*) filter(where gap_s<=30) close_matches,min(gap_s) closest
    from hits where prior is null or hit-prior>=interval '10 minutes'
    group by player_a,player_b
    having count(*)>=10 and count(*) filter(where gap_s<=30)>=5
      and count(*)*4>=max(volume) and max(hit)-min(hit)>=interval '4 hours'
      and max(hit)>=now()-interval '1 hour'
  )
  select user_id,null::uuid,jsonb_build_object(
    'category','PACK_AUTOMATION_REVIEW','pattern','repeated_cadence','reviewScore',70,
    'firstHit',previous,'lastHit',latest,'quantity',qty,
    'minSeconds',round(low_s,3),'maxSeconds',round(high_s,3))
  from repeated
  union all
  select player_a,player_b,jsonb_build_object(
    'category','PACK_SYNC_REVIEW','pattern','offset_pair','reviewScore',70,
    'firstHit',first_hit,'lastHit',last_hit,'matches',matches,
    'closeMatches',close_matches,'closestMs',round(closest*1000,1))
  from pairs
$$;
revoke all on function public.anticheat_pack_pattern_candidates() from public,anon,authenticated,service_role;

-- Keep routing, escaping and disabled mentions in the existing formatter.
do $routing$
declare f text; patched text;
begin
  f:=pg_get_functiondef('public.format_anticheat_discord_alert()'::regprocedure);
  patched:=replace(f,'elsif category=''PACK_AUTOMATION_REVIEW'' then',$branch$
    elsif category='PACK_AUTOMATION_REVIEW' and e.metadata->>'pattern'='repeated_cadence' then
      subject_title:='Cadence répétée sur plusieurs jours';
      summary:='Deux séries distinctes de Regular Packs sur 7 jours. Vérification humaine uniquement. Aucune sanction automatique.';
      fields:=jsonb_build_array(
        jsonb_build_object('name','Compte','value',public.anticheat_discord_profile(e.actor_user_id)),
        jsonb_build_object('name','Priorité de revue','value',(e.metadata->>'reviewScore')||'/100'),
        jsonb_build_object('name','Rythme observé','value',
          format('Deux séries de 5 lots ×%s. Les 8 intervalles durent entre %s et %s secondes.',
            e.metadata->>'quantity',e.metadata->>'minSeconds',e.metadata->>'maxSeconds')),
        jsonb_build_object('name','Fin des séries (Paris)','value',
          to_char((e.metadata->>'firstHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')
          ||' et '||to_char((e.metadata->>'lastHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')));
    elsif category='PACK_SYNC_REVIEW' and e.metadata->>'pattern'='offset_pair' then
      subject_title:='Ouvertures rapprochées entre deux comptes';
      summary:='Lots de Regular Packs de même taille sur 24 h. Vérification humaine uniquement. Aucune sanction automatique.';
      fields:=jsonb_build_array(
        jsonb_build_object('name','Comptes','value',public.anticheat_discord_profile(e.actor_user_id)
          ||chr(10)||public.anticheat_discord_profile(e.counterparty_user_id)),
        jsonb_build_object('name','Priorité de revue','value',(e.metadata->>'reviewScore')||'/100'),
        jsonb_build_object('name','Horaires serveur','value',
          format('%s coïncidences à 60 s ou moins, dont %s à 30 s ou moins. Écart minimum de %s ms.',
            e.metadata->>'matches',e.metadata->>'closeMatches',e.metadata->>'closestMs')),
        jsonb_build_object('name','Première et dernière coïncidence (Paris)','value',
          to_char((e.metadata->>'firstHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')
          ||' → '||to_char((e.metadata->>'lastHit')::timestamptz at time zone 'Europe/Paris','DD/MM HH24:MI:SS')));
    elsif category='PACK_AUTOMATION_REVIEW' then
$branch$);
  if patched=f then raise exception 'UNKNOWN_PACK_ALERT_FORMATTER';end if;
  execute patched;
end $routing$;

create or replace function public.run_anticheat_pack_sync()
returns void language plpgsql set search_path='' as $$
declare signals jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('anticheat-pack-sync',0))
    then return; end if;

  delete from public.pack_review_priorities where observed_at<=now()-interval '24 hours';
  -- Evaluate each detector just once, independently of notification settings.
  select jsonb_agg(s) into signals from (
    select p.player_a,p.player_b,jsonb_build_object('category','PACK_SYNC_REVIEW',
        'sharedNetwork',true,'reviewScore',70,'matches',p.regular_and_decision,
        'decisionCount',p.decision_count,'closestMs',p.closest_ms,'firstHit',p.first_hit,'lastHit',p.last_hit) details
    from public.anticheat_pack_sync_candidates() p
    union all
    select * from public.anticheat_pack_automation_candidates()
    union all
    select * from public.anticheat_pack_pattern_candidates()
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
    -- Keep every priority above, but never queue two notices for the same
    -- subject in one pass. Prefer stronger evidence, then the stricter detector.
    with notices as (
      select distinct on (player_a,player_b) player_a,player_b,details
      from jsonb_to_recordset(signals) p(player_a uuid,player_b uuid,details jsonb)
      order by player_a,player_b,(details->>'reviewScore')::int desc,details?'pattern'
    ), queued as (
      insert into public.anticheat_events(event_type,actor_user_id,counterparty_user_id,subject_id,metadata)
      select 'anticheat_operational_alert',p.player_a,p.player_b,gen_random_uuid(),p.details
      from notices p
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

commit;

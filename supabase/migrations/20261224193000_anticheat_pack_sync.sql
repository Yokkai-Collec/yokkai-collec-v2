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

-- Preserve existing routing, profile escaping, disabled mentions and retries.
do $routing$
declare f text; patched text;
begin
  f:=pg_get_functiondef('public.format_anticheat_discord_alert()'::regprocedure);
  patched:=replace(f,'elsif category=''FARM_CONFIRMED'' then',$branch$
    elsif category='PACK_SYNC_REVIEW' then
      subject_title:='Ouvertures de packs synchronisées';
      summary:='Réseau commun observé sur 24 h. Vérification humaine uniquement. Aucune sanction automatique.';
      fields:=jsonb_build_array(
        jsonb_build_object('name','Comptes','value',public.anticheat_discord_profile(e.actor_user_id)
          ||chr(10)||public.anticheat_discord_profile(e.counterparty_user_id)),
        jsonb_build_object('name','Ouvertures à 1 s ou moins sur 24 h','value',
          format('%s au total dont %s Decision Pack · écart minimum %s ms',
            e.metadata->>'matches',e.metadata->>'decisionCount',e.metadata->>'closestMs')),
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

-- No event_subjects, risk points, policy jobs or writes to gameplay tables.
create function public.run_anticheat_pack_sync()
returns void language plpgsql set search_path='' as $$
begin
  if not public.anticheat_runtime_flag_enabled('discord_alerts_v2')
    or not exists(select from public.anticheat_discord_config where id)
    or not pg_try_advisory_xact_lock(hashtextextended('anticheat-pack-sync',0))
    then return; end if;

  with queued as (
    insert into public.anticheat_events(event_type,actor_user_id,counterparty_user_id,subject_id,metadata)
    select 'anticheat_operational_alert',p.player_a,p.player_b,gen_random_uuid(),
      jsonb_build_object('category','PACK_SYNC_REVIEW','matches',p.regular_and_decision,
        'decisionCount',p.decision_count,'closestMs',p.closest_ms,'firstHit',p.first_hit,'lastHit',p.last_hit)
    from public.anticheat_pack_sync_candidates() p
    where not exists (
      select from public.anticheat_events e where e.event_type='anticheat_operational_alert'
        and e.metadata->>'category'='PACK_SYNC_REVIEW'
        and e.actor_user_id=p.player_a and e.counterparty_user_id=p.player_b
        and e.occurred_at>=now()-interval '24 hours'
    )
    returning id
  )
  insert into public.anticheat_discord_outbox(event_id,payload) select id,'{}' from queued;
end $$;
revoke all on function public.run_anticheat_pack_sync() from public,anon,authenticated,service_role;
select cron.schedule('anticheat-pack-sync','8,23,38,53 * * * *','select public.run_anticheat_pack_sync();');

commit;

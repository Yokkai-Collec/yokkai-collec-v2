-- Keep the cached card totals independent of Prestige. Reading the current
-- (owner, binder) stage at ranking time also handles promotions without a
-- card transfer, including a Master who has not selected a Diamond yet.
begin;
set local lock_timeout = '3s';

-- Both paths must add the bonus BEFORE computing global ranks. Limit changes
-- in the public RPC to the progress-score branch; a single license keeps its
-- existing completion percentage, and earlier ranking modes remain available.
do $patch$
declare
  fn regprocedure;
  cached boolean;
  src text;
  branch text;
  updated text;
  active text;
  marker text;
  bonus_ctes text := $sql$
    prestige_rates as (select array[15,50,150] as points, 3 as per_card),
    active_stages as (
      /* ACTIVE_STAGES */
    ), bonuses as (
      select a.user_id, sum(case when a.stage=1 then least(r.points[1], r.per_card*a.total)
                                 else r.points[a.stage] end) as bonus,
        array[count(*) filter(where a.stage=1), count(*) filter(where a.stage=2),
              count(*) filter(where a.stage=3)] as stages
      from active_stages a cross join prestige_rates r
      group by a.user_id
    ), counts as materialized (
      select c.*, c.card_points + coalesce(b.bonus,0) as completion_score,
        coalesce(b.bonus,0) as prestige_bonus, coalesce(b.stages,array[0,0,0]) as prestige_counts
      from card_totals c left join bonuses b using(user_id)
    ), ranked as materialized ($sql$;
begin
  foreach fn in array array[
    'public.license_progress_leaderboard_cached(uuid,integer,integer,text,boolean)'::regprocedure,
    'public.get_license_leaderboard(text,integer,integer,text,boolean)'::regprocedure
  ] loop
    src := replace(pg_get_functiondef(fn),chr(13),'');
    cached := fn = 'public.license_progress_leaderboard_cached(uuid,integer,integer,text,boolean)'::regprocedure;
    if cached then
      branch := src;
      -- Reuse the same versioned mandatory-card counts as the album list.
      -- During pending ownership changes, always consult the live inventory.
      active := $sql$
        select b.user_id,b.stage,t.total
        from public.binder_prestige b join players p using(user_id)
        left join dirty d using(user_id)
        left join public.collection_scores s using(user_id)
        left join public.catalogue_links_cache_state v on v.singleton
        join public.catalogue_binder_totals_cache t on t.binder_key=b.binder_key
        where case when d.user_id is null and v.version=v.built_version
          and s.binder_progress->>'version'=v.version::text and t.total is not null
          and not exists(select from public.collection_score_changes e where e.user_id=b.user_id)
          then t.total>0 and (s.binder_progress->'counts'->>b.binder_key)::int=t.total
          else public.prestige_binder_complete(b.user_id,b.binder_key) end
      $sql$;
    else
      branch := split_part(split_part(src,'-- BEGIN PROGRESS_SCORE_V2',2),'-- END PROGRESS_SCORE_V2',1);
      -- The live path already built the exact set of completed binders.
      -- Legacy franchise names cannot be compared to canonical binder keys.
      active := $sql$
        select b.user_id,b.stage,t.total
        from public.binder_prestige b join completed_binders c using(user_id,binder_key)
        join binder_totals t using(binder_key)
        where chosen not like '%:legacy'
        union all
        select b.user_id,b.stage,t.total
        from public.binder_prestige b join players p using(user_id)
        join public.catalogue_binder_totals t using(binder_key)
        where chosen like '%:legacy' and public.prestige_binder_complete(b.user_id,b.binder_key)
      $sql$;
    end if;
    foreach marker in array array[
      '), counts as materialized (', '), ranked as materialized (',
      'coalesce(s.completion_score,0)::bigint completion_score,',
      '''scoreVersion'',2,', '''value'',completion_score,''completionScore'',completion_score,',
      '''completionScore'',completion_score,''completedLicenses'','
    ] loop
      if cardinality(string_to_array(branch,marker)) is distinct from 2 then
        raise exception 'Unexpected license score definition in % at %',fn,marker;
      end if;
    end loop;
    updated := replace(branch, '), counts as materialized (', '), card_totals as materialized (');
    updated := replace(updated,'coalesce(s.completion_score,0)::bigint completion_score,',
      'coalesce(s.completion_score,0)::bigint card_points,');
    updated := replace(updated,'), ranked as materialized (',
      '), ' || replace(bonus_ctes,'/* ACTIVE_STAGES */',active));
    updated := replace(updated,'''scoreVersion'',2,',
      '''scoreVersion'',3,''prestigeWeights'',(select points from prestige_rates),''prestigePerCard'',(select per_card from prestige_rates),');
    updated := replace(updated,'''completionScore'',completion_score,',
      '''completionScore'',completion_score,''prestigeBonus'',prestige_bonus,''prestigeCounts'',prestige_counts,');
    src := replace(src,branch,updated);
    if not cached then
      if cardinality(string_to_array(src,'licenses:progress-score:v2')) <> 3 then
        raise exception 'Unexpected license score history keys';
      end if;
      src := replace(src,'licenses:progress-score:v2','licenses:progress-score:v3');
    end if;
    execute src;
  end loop;
end
$patch$;
commit;

-- Both cron workers share a transaction lock. Keep all batches atomic and
-- restrict parallel workers only inside these maintenance functions.
begin;
set local lock_timeout = '3s';

create or replace function public.fold_collection_score_changes() returns void
language plpgsql set search_path='' set max_parallel_workers_per_gather=0 as $$
declare
  pending uuid[];
  batch_size constant integer := 64;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then return; end if;
  perform pg_advisory_xact_lock(hashtext('public.score_cache_writer'));

  -- Capture the queue once. Later appends remain visible to the live ranking.
  with version as materialized (
    select version::text revision from public.catalogue_links_cache_state where singleton and version=built_version
  ), candidates as (
    select user_id from public.collection_score_changes union
    (select user_id from public.collection_scores
      where card_counts is null or score_breakdown is null or
        (exists(select from version) and binder_progress->>'version' is distinct from (select revision from version))
      order by user_id limit 25)
  )
  select array_agg(user_id order by user_id) into pending from candidates;
  if pending is null then return; end if;

  for i in 1..cardinality(pending) by batch_size loop
    -- Delete and score in one snapshot so concurrent changes cannot be lost.
    with changed as materialized (
      select unnest(pending[i:i+batch_size-1]) as user_id
    ), removed as (
      delete from public.collection_score_changes q using changed c where q.user_id=c.user_id
    ), version as materialized (
      select version::text revision from public.catalogue_links_cache_state where singleton and version=built_version
    ), totals as materialized (
      select * from public.collection_score_details(array(select user_id from changed))
    ), empty_profiles as (
      delete from public.collection_scores s using changed c where c.user_id=s.user_id
        and not exists(select from totals t where t.user_id=c.user_id)
    )
    insert into public.collection_scores as target
      (user_id,score,unique_variants,infinity_variants,shiny_variants,card_counts,score_breakdown,binder_progress)
      select t.*,case when v.revision is not null then
        public.next_binder_progress(t.user_id,s.binder_progress,v.revision) end
      from totals t left join version v on true
      left join public.collection_scores s on s.user_id=t.user_id
      where exists(select 1 from auth.users u where u.id=t.user_id)
      on conflict(user_id) do update set score=excluded.score,unique_variants=excluded.unique_variants,
        infinity_variants=excluded.infinity_variants,shiny_variants=excluded.shiny_variants,
        card_counts=excluded.card_counts,score_breakdown=excluded.score_breakdown,binder_progress=excluded.binder_progress;
  end loop;
end;
$$;

create or replace function public.fold_license_score_changes() returns void
language plpgsql set search_path='' set max_parallel_workers_per_gather=0 as $$
declare
  pending uuid[];
  links_ready bigint;
  scored bigint;
  batch_size constant integer := 64;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_license_score_changes')) then return; end if;
  perform pg_advisory_xact_lock(hashtext('public.score_cache_writer'));
  select built_version into links_ready from public.catalogue_links_cache_state
    where singleton and version=built_version;
  if links_ready is null then return; end if;
  select links_version into scored from public.license_score_state where singleton;

  if scored is distinct from links_ready then
    delete from public.license_score_changes;
    delete from public.license_progress_scores;
    select array_agg(id order by id) into pending from auth.users;
  else
    with removed as (delete from public.license_score_changes returning user_id)
    select array_agg(distinct user_id order by user_id) into pending from removed;
    if pending is null then return; end if;
    delete from public.license_progress_scores where user_id=any(pending);
  end if;

  for i in 1..coalesce(cardinality(pending),0) by batch_size loop
    insert into public.license_progress_scores
      select t.* from public.license_progress_totals(pending[i:i+batch_size-1]) t
      where exists(select from auth.users u where u.id=t.user_id);
  end loop;

  -- Publish the version only after the last batch, including an empty catalogue.
  if scored is distinct from links_ready then
    update public.license_score_state set links_version=links_ready,
      total_licenses=(select count(distinct binder_key) from public.catalogue_binder_links where counts_for_completion)
      where singleton;
  end if;
end;
$$;
commit;

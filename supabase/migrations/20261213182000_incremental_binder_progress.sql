begin;
set local lock_timeout='2s';
-- This private table already tracks ownership changes via the score queue.
-- A duplicate copy does not affect completion. Only first/last copies matter.
alter table public.collection_scores add column binder_progress jsonb;

create function public.next_binder_progress(owner_id uuid, previous jsonb, revision text)
returns jsonb language sql stable set search_path='' as $$
  with current_cards as materialized (
    select distinct card_id from public.user_cards where user_id=owner_id
  ), previous_cards as (
    select value::uuid card_id from jsonb_array_elements_text(previous->'cards')
    where previous->>'version'=revision
  ), changes as (
    select coalesce(c.card_id,p.card_id) card_id,case when p.card_id is null then 1 else -1 end delta
    from current_cards c full join previous_cards p using(card_id)
    where c.card_id is null or p.card_id is null
  ), contributions as (
    select distinct l.binder_key,d.card_id,d.delta from changes d
    join public.catalogue_binder_links l using(card_id) where l.counts_for_completion
  ), totals as (
    select key,sum(amount) amount from (
      select key,value::integer amount from jsonb_each_text(previous->'counts')
      where previous->>'version'=revision
      union all select binder_key,delta from contributions
    ) combined group by key having sum(amount)>0
  )
  select jsonb_build_object('version',revision,
    'cards',coalesce((select jsonb_agg(card_id) from current_cards),'[]'::jsonb),
    'counts',coalesce((select jsonb_object_agg(key,amount) from totals),'{}'::jsonb))
$$;
revoke all on function public.next_binder_progress(uuid,jsonb,text) from public,anon,authenticated,service_role;

create or replace function public.fold_collection_score_changes() returns void
language plpgsql set search_path='' as $$
declare changed uuid[]; revision text;
begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then return; end if;
  with removed as (delete from public.collection_score_changes returning user_id)
  select array_agg(distinct removed.user_id) into changed from removed;
  select version::text into revision from public.catalogue_links_cache_state
    where singleton and version=built_version;
  changed := changed || array(select user_id from public.collection_scores
    where card_counts is null or score_breakdown is null or (revision is not null and binder_progress->>'version' is distinct from revision)
    order by user_id limit 25);
  if cardinality(changed)=0 then return; end if;

  -- Keep the previous snapshot until its deltas have been folded. A concurrent
  -- mutation remains queued and readers fall back to live data until the next fold.
  delete from public.collection_scores s where s.user_id=any(changed)
    and not exists(select 1 from public.user_cards u where u.user_id=s.user_id);
  insert into public.collection_scores as target
    (user_id,score,unique_variants,infinity_variants,shiny_variants,card_counts,score_breakdown,binder_progress)
    select t.*,case when revision is not null then
      public.next_binder_progress(t.user_id,s.binder_progress,revision) end
    from public.collection_score_details(changed) t
    left join public.collection_scores s on s.user_id=t.user_id
    where exists(select 1 from auth.users u where u.id=t.user_id)
    on conflict(user_id) do update set score=excluded.score,unique_variants=excluded.unique_variants,
      infinity_variants=excluded.infinity_variants,shiny_variants=excluded.shiny_variants,
      card_counts=excluded.card_counts,score_breakdown=excluded.score_breakdown,binder_progress=excluded.binder_progress;
end;
$$;

-- Both existing overloads retain their owner ACLs, editorial rules and
-- category-filtered live path. Fail the migration if either definition changed.
do $migration$
declare fn regprocedure; definition text;
  original text:=$old$select l.binder_key,count(distinct o.card_id)::integer as owned
        from owned o join public.catalogue_binder_links l on l.card_id=o.card_id and l.counts_for_completion group by l.binder_key$old$;
begin
  foreach fn in array array[
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer)'::regprocedure,
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer,boolean)'::regprocedure
  ] loop
    definition:=pg_get_functiondef(fn);
    if strpos(definition,original)=0 or strpos(definition,'stats as materialized (')=0 then
      raise exception 'Unexpected album query %',fn;
    end if;
    definition:=replace(definition,'stats as materialized (',$new$progress_cache as materialized (
      select s.binder_progress->'counts' counts
      from public.collection_scores s join public.catalogue_links_cache_state v on v.singleton
      where s.user_id=owner_id and v.version=v.built_version and s.binder_progress->>'version'=v.version::text
        and not exists(select 1 from public.collection_score_changes q where q.user_id=owner_id)
    ), stats as materialized ($new$);
    execute replace(definition,original,$new$select key as binder_key,value::integer as owned
        from jsonb_each_text((select counts from progress_cache))
        union all
        select l.binder_key,count(distinct o.card_id)::integer as owned
        from owned o join public.catalogue_binder_links l on l.card_id=o.card_id and l.counts_for_completion
        where not exists(select 1 from progress_cache) group by l.binder_key$new$);
  end loop;
end $migration$;

-- Only aggregate the owner's copies for the currently opened binder.
do $cards$
declare definition text:=pg_get_functiondef(
  'public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)'::regprocedure);
  original text:='from public.user_cards uc where uc.user_id=owner_id group by uc.card_id';
begin
  if strpos(definition,original)=0 or strpos(definition,'candidate_ids as materialized')=0 then
    raise exception 'Unexpected binder card query';
  end if;
  execute replace(definition,original,
    'from public.user_cards uc where uc.user_id=owner_id
      and uc.card_id in (select card_id from candidate_ids) group by uc.card_id');
end $cards$;
commit;

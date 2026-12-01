begin;
set local lock_timeout = '3s';

-- Blackout has its own identity without changing any source franchise or card.
-- Ordinary license links still include every edition; only their counters differ.
create view public.catalogue_event_binder_links with (security_invoker = true) as
select c.id as card_id, c.categorie as category, 'Blackout'::text as source_license,
  'series:0dd0e236-2f4d-4410-9e4b-c2f814910724'::text as binder_key,
  'Blackout'::text as display_name, 'series'::text as origin,
  '0dd0e236-2f4d-4410-9e4b-c2f814910724'::uuid as series_binder_id,
  true as counts_for_completion
from public.cards c
where c.event_only and c.source = 'manual' and c.source_id like 'blackout-%'
  and c.rarete_base = 'LR';
revoke all on public.catalogue_event_binder_links from public, anon, authenticated, service_role;
grant select on public.catalogue_event_binder_links to authenticated;

create view public.catalogue_legacy_binder_links with (security_invoker = true) as
select f.card_id, f.franchise, c.categorie, not c.event_only as counts_for_completion
from public.card_franchises f join public.cards c on c.id=f.card_id
union all
select e.card_id, e.display_name, e.category, e.counts_for_completion
from public.catalogue_event_binder_links e;
revoke all on public.catalogue_legacy_binder_links from public, anon, authenticated, service_role;
grant select on public.catalogue_legacy_binder_links to authenticated;

alter table public.catalogue_binder_links_cache
  add column counts_for_completion boolean not null default true;

create or replace view public.catalogue_binder_links_source with (security_barrier = true) as
select raw.card_id, raw.category, raw.source_license,
  case when scoped.id is not null then 'series:' || scoped.id::text
       when grouped.id is not null then 'series:' || grouped.id::text
       else raw.binder_key end as binder_key,
  coalesce(scoped.display_name, grouped.display_name, raw.display_name) as display_name,
  case when scoped.id is not null or grouped.id is not null then 'series'
       else raw.origin end as origin,
  coalesce(scoped.id, grouped.id, raw.series_binder_id) as series_binder_id,
  not card.event_only as counts_for_completion
from public.catalogue_binder_links_unmerged raw
join public.cards card on card.id=raw.card_id
left join public.catalogue_binder_source_merges association
  on association.category=raw.category and association.source_license=raw.source_license
left join public.catalogue_binder_groups scoped
  on scoped.id=association.group_id and scoped.enabled
left join public.catalogue_binder_group_merges redirect on redirect.old_key=raw.binder_key
left join public.catalogue_binder_groups grouped on grouped.id=redirect.group_id and grouped.enabled
union all
select e.card_id, e.category, e.source_license, e.binder_key, e.display_name,
  e.origin, e.series_binder_id, e.counts_for_completion
from public.catalogue_event_binder_links e;

create or replace view public.catalogue_binder_links with (security_barrier = true) as
select c.card_id, c.category, c.source_license, c.binder_key, c.display_name,
  c.origin, c.series_binder_id, c.counts_for_completion
from public.catalogue_binder_links_cache c
where (select s.version = s.built_version from public.catalogue_links_cache_state s where s.singleton)
union all
select l.card_id, l.category, l.source_license, l.binder_key, l.display_name,
  l.origin, l.series_binder_id, l.counts_for_completion
from public.catalogue_binder_links_source l
where not (select s.version = s.built_version from public.catalogue_links_cache_state s where s.singleton);

create or replace view public.catalogue_binder_totals with (security_barrier = true) as
select t.binder_key, t.license, t.origin, t.category, t.total
from public.catalogue_binder_totals_cache t
where (select s.version = s.built_version from public.catalogue_links_cache_state s where s.singleton)
union all
select l.binder_key, min(l.display_name), min(l.origin), min(l.category),
  (count(distinct l.card_id) filter (where l.counts_for_completion))::integer
from public.catalogue_binder_links_source l
where not (select s.version = s.built_version from public.catalogue_links_cache_state s where s.singleton)
group by l.binder_key;

drop trigger catalogue_links_changed on public.cards;
create trigger catalogue_links_changed
  after insert or delete or truncate or update of categorie, franchise, id, source, source_id, event_only, rarete_base
  on public.cards for each statement execute function public.bump_catalogue_links_version();

-- Keep the existing RPC definitions, overloads, ACLs and privacy predicates.
-- Assert every replacement so a change to an earlier definition fails the replay.
-- Normalize line endings retained in function bodies from historical deployments.
do $patch$
declare
  patch record;
  target regprocedure;
  definition text;
begin
  for patch in select * from (values
    ('public.refresh_catalogue_links_cache()', 'l.origin, l.series_binder_id', 'l.origin, l.series_binder_id, l.counts_for_completion'),
    ('public.refresh_catalogue_links_cache()', 'count(distinct l.card_id)::integer', '(count(distinct l.card_id) filter (where l.counts_for_completion))::integer'),
    ('public.get_binder_catalogue_totals()', 'count(distinct l.card_id)::integer', '(count(distinct l.card_id) filter (where l.counts_for_completion))::integer'),
    ('public.get_card_binder_metadata(uuid[])', 'l.origin, l.series_binder_id',
      'l.origin, l.series_binder_id, l.counts_for_completion'),
    ('public.get_card_binder_metadata(uuid[])', '''origin'', l.origin,',
      '''origin'', l.origin, ''countsForCompletion'', l.counts_for_completion,'),
    ('public.get_profile_details_with_binders(text)', 'count(distinct l.card_id) as total,count(distinct owned.card_id) as owned',
      'count(distinct l.card_id) filter (where l.counts_for_completion) as total,count(distinct owned.card_id) filter (where l.counts_for_completion) as owned'),
    ('public.get_profile_details_with_binders(text)', 'least(100,round(owned::numeric*100/nullif(total,0)))',
      'least(100,coalesce(round(owned::numeric*100/nullif(total,0)),0))'),
    ('public.get_profile_details(text)', 'join public.card_franchises links on links.franchise = f.license',
      'join public.catalogue_legacy_binder_links links on links.franchise = f.license'),
    ('public.get_profile_details(text)', 'from public.card_franchises cover_link',
      'from public.catalogue_legacy_binder_links cover_link'),
    ('public.get_profile_details(text)', 'round(100.0 * count(distinct owned.card_id) / nullif(count(distinct c.id),0))',
      'coalesce(round(100.0 * count(distinct owned.card_id) / nullif(count(distinct c.id),0)),0)'),
    ('public.get_profile_details(text)', 'count(distinct c.id)',
      '(count(distinct c.id) filter (where links.counts_for_completion))'),
    ('public.get_profile_details(text)', 'count(distinct owned.card_id)',
      '(count(distinct owned.card_id) filter (where links.counts_for_completion))'),
    ('public.get_profile_featured_items(uuid)', 'count(distinct link.card_id)::integer total,count(distinct owned.card_id)::integer owned',
      '(count(distinct link.card_id) filter (where link.counts_for_completion))::integer total,(count(distinct owned.card_id) filter (where link.counts_for_completion))::integer owned'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      'candidate_ids as materialized (',
      'candidate_ids as materialized (
      select e.card_id from public.catalogue_event_binder_links e where e.binder_key=chosen
      union'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      'select c.*,o.card_id',
      'select c.*,l.counts_for_completion,o.card_id'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      'from candidate_ids i join public.cards c on c.id=i.card_id left join owned o on o.card_id=c.id',
      'from candidate_ids i join public.cards c on c.id=i.card_id left join owned o on o.card_id=c.id
      cross join lateral (
        select links.counts_for_completion from public.catalogue_binder_links links
        where links.card_id=c.id and links.binder_key=chosen limit 1
      ) l'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      '        and exists(select 1 from public.catalogue_binder_links l where l.card_id=c.id and l.binder_key=chosen offset 0)',
      ''),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      'row_number() over(order by',
      'row_number() over(order by counts_for_completion desc,'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      '''customImageUrl'',custom_image_url,''owned'',owned) order by position',
      '''customImageUrl'',custom_image_url,''owned'',owned) ||
        case when counts_for_completion then ''{}''::jsonb else jsonb_build_object(''countsForCompletion'',false) end order by position'),
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)',
      '''binderTotal'',(select count(*) from catalogue),''binderOwned'',(select count(*) from catalogue where owned)',
      '''binderTotal'',(select count(*) from catalogue where counts_for_completion),''binderOwned'',(select count(*) from catalogue where owned and counts_for_completion)'),
    ('public.license_progress_totals(uuid[])',
      'from owned o join public.catalogue_binder_links l on l.card_id=o.card_id',
      'from owned o join public.catalogue_binder_links l on l.card_id=o.card_id and l.counts_for_completion'),
    ('public.license_progress_totals(uuid[])',
      'where l.binder_key in (select p.binder_key from progress p)',
      'where l.counts_for_completion and l.binder_key in (select p.binder_key from progress p)'),
    ('public.fold_license_score_changes()',
      'count(distinct l.binder_key) from public.catalogue_binder_links l',
      'count(distinct l.binder_key) from public.catalogue_binder_links l where l.counts_for_completion')
  ) as patches(routine, before_sql, after_sql)
  loop
    definition := replace(pg_get_functiondef(patch.routine::regprocedure), chr(13), '');
    if strpos(definition, patch.before_sql) = 0 then
      raise exception 'EVENT_BINDER_PATCH_MISSING: %: %', patch.routine, patch.before_sql;
    end if;
    execute replace(definition, patch.before_sql, patch.after_sql);
  end loop;

  foreach target in array array[
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer)'::regprocedure,
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer,boolean)'::regprocedure
  ] loop
    definition := replace(pg_get_functiondef(target), chr(13), '');
    if strpos(definition, 'from owned o join public.catalogue_binder_links l on l.card_id=o.card_id group by') = 0
      or strpos(definition, 'count(distinct l.card_id)::integer as total,count(distinct o.card_id)::integer as owned') = 0 then
      raise exception 'EVENT_BINDER_STATS_PATCH_MISSING: %', target;
    end if;
    definition := replace(definition,
      'from owned o join public.catalogue_binder_links l on l.card_id=o.card_id group by',
      'from owned o join public.catalogue_binder_links l on l.card_id=o.card_id and l.counts_for_completion group by');
    definition := replace(definition,
      'count(distinct l.card_id)::integer as total,count(distinct o.card_id)::integer as owned',
      '(count(distinct l.card_id) filter (where l.counts_for_completion))::integer as total,(count(distinct o.card_id) filter (where l.counts_for_completion))::integer as owned');
    definition := replace(definition, 'least(100,round(owned::numeric*100/nullif(total,0)))',
      'least(100,coalesce(round(owned::numeric*100/nullif(total,0)),0))');
    definition := replace(definition, 'owned::numeric/nullif(total,0) desc,', 'owned::numeric/nullif(total,0) desc nulls last,');
    definition := replace(definition, 'order by case c.rarete_base', 'order by l.counts_for_completion desc, case c.rarete_base');
    execute definition;
  end loop;
end
$patch$;

-- Older catalogue clients share the same progress rules and still see event cards.
do $legacy$
declare
  target regprocedure;
  definition text;
begin
  foreach target in array array[
    'public.get_panini_albums_page(text,text,integer,integer,boolean)'::regprocedure,
    'public.get_panini_albums_page(text,text,integer,integer,boolean,boolean)'::regprocedure,
    'public.get_friend_panini_albums_page(uuid,text,text,integer,integer)'::regprocedure
  ] loop
    definition := replace(pg_get_functiondef(target), chr(13), '');
    if strpos(definition, 'select c.id, links.franchise as license') = 0
      or strpos(definition, 'count(owned.card_id)::integer as owned') = 0 then
      raise exception 'EVENT_PANINI_STATS_PATCH_MISSING: %', target;
    end if;
    definition := replace(definition,
      'select c.id, links.franchise as license
      from public.cards c
      join public.card_franchises links on links.card_id = c.id
      where cardinality(safe_categories) = 0 or upper(btrim(c.categorie)) = any(safe_categories)',
      'select links.card_id as id, links.franchise as license, links.counts_for_completion
      from public.catalogue_legacy_binder_links links
      where cardinality(safe_categories) = 0 or upper(btrim(links.categorie)) = any(safe_categories)');
    if strpos(definition, 'from public.catalogue_legacy_binder_links links') = 0 then
      raise exception 'EVENT_PANINI_CATALOGUE_PATCH_MISSING: %', target;
    end if;
    definition := replace(definition, 'count(*)::integer as total,',
      '(count(*) filter (where catalogue.counts_for_completion))::integer as total,');
    definition := replace(definition, 'count(owned.card_id)::integer as owned,',
      '(count(owned.card_id) filter (where catalogue.counts_for_completion))::integer as owned,');
    definition := replace(definition, 'least(100, round(selected.owned::numeric * 100 / nullif(selected.total, 0)))',
      'least(100, coalesce(round(selected.owned::numeric * 100 / nullif(selected.total, 0)), 0))');
    definition := replace(definition, 'nullif(progress.total, 0)) desc,',
      'nullif(progress.total, 0)) desc nulls last,');
    definition := replace(definition, 'nullif(selected.total, 0)) desc,',
      'nullif(selected.total, 0)) desc nulls last,');
    definition := replace(definition, 'order by l.license,',
      'order by l.license, l.counts_for_completion desc,');
    execute definition;
  end loop;

  definition := replace(pg_get_functiondef('public.get_friend_panini_album_cards_page(uuid,text,text,text,boolean,integer,integer,text)'::regprocedure), chr(13), '');
  if strpos(definition, 'with matching as materialized (') = 0
    or strpos(definition, 'from public.card_franchises links') = 0 then
    raise exception 'EVENT_PANINI_CARDS_PATCH_MISSING';
  end if;
  definition := replace(definition, 'with matching as materialized (',
    'with catalogue as materialized (');
  definition := replace(definition, 'select c.id, c.nom, c.categorie, c.franchise, c.rarete_base, c.image_url,',
    'select c.id, c.nom, c.categorie, c.franchise, c.rarete_base, c.image_url, links.counts_for_completion,');
  definition := replace(definition,
    'from public.cards c
      where exists (select 1 from public.card_franchises links
          where links.card_id = c.id and links.franchise = safe_license)
        and (cardinality(safe_categories) = 0 or upper(btrim(c.categorie)) = any(safe_categories))',
    'from public.cards c
      cross join lateral (
        select bool_or(l.counts_for_completion) as counts_for_completion
        from public.catalogue_legacy_binder_links l where l.card_id=c.id and l.franchise=safe_license
        having count(*) > 0
      ) links
      where (cardinality(safe_categories) = 0 or upper(btrim(c.categorie)) = any(safe_categories))
    ), matching as materialized (
      select * from catalogue c where true');
  if strpos(definition, 'from catalogue c where true') = 0 then raise exception 'EVENT_PANINI_MATCHING_PATCH_MISSING'; end if;
  definition := replace(definition, 'order by case rarete_base',
    'order by counts_for_completion desc, case rarete_base');
  definition := replace(definition, 'order by case selected.rarete_base',
    'order by selected.counts_for_completion desc, case selected.rarete_base');
  definition := replace(definition,
    '''image'', selected.image_url, ''owned'', selected.owned
      ) order by selected.counts_for_completion',
    '''image'', selected.image_url, ''owned'', selected.owned
      ) || case when selected.counts_for_completion then ''{}''::jsonb
        else jsonb_build_object(''countsForCompletion'',false) end
        order by selected.counts_for_completion');
  definition := replace(definition, '''total'', (select count(*)::integer from eligible)
    ) from selected',
    '''total'', (select count(*)::integer from eligible)
    ) || case when exists(select 1 from catalogue where not counts_for_completion)
      or exists(select 1 from public.catalogue_event_binder_links e where e.display_name=safe_license)
      then jsonb_build_object(
        ''binderTotal'', (select count(*) from catalogue where counts_for_completion),
        ''binderOwned'', (select count(*) from catalogue where owned and counts_for_completion)
      ) else ''{}''::jsonb end
    from selected');
  if strpos(definition, 'jsonb_build_object(''countsForCompletion'',false)') = 0
    or strpos(definition, 'e.display_name=safe_license') = 0 then
    raise exception 'EVENT_PANINI_OUTPUT_PATCH_MISSING';
  end if;
  execute definition;
end
$legacy$;

create or replace function public.get_panini_album_cards_page(
  p_license text, p_query text default '', p_category text default '',
  p_owned_only boolean default false, p_offset integer default 0, p_limit integer default 24
) returns jsonb language sql stable security invoker set search_path = '' as $$
  select public.get_panini_album_cards_page(p_license, p_query, p_category, p_owned_only, p_offset, p_limit, '');
$$;

create or replace function public.get_friend_panini_album_cards_page(
  p_friend_id uuid, p_license text, p_query text default '', p_category text default '',
  p_owned_only boolean default false, p_offset integer default 0, p_limit integer default 24
) returns jsonb language sql stable security definer set search_path = '' as $$
  select public.get_friend_panini_album_cards_page(p_friend_id, p_license, p_query, p_category,
    p_owned_only, p_offset, p_limit, '');
$$;

-- Rankings measure the same completions as the binder list, while the
-- existing distinct-card and rarity scores still count owned cards normally.
do $rankings$
declare
  definition text;
  original text;
begin
  original := replace(pg_get_functiondef('public.get_license_leaderboard(text,integer,integer,text,boolean)'::regprocedure), chr(13), '');
  definition := replace(original, 'where chosen not like ''%:legacy''',
    'where chosen not like ''%:legacy'' and l.counts_for_completion');
  definition := replace(definition, 'l.franchise from public.card_franchises l',
    'l.franchise from public.catalogue_legacy_binder_links l');
  definition := replace(definition, 'where chosen like ''%:legacy''',
    'where chosen like ''%:legacy'' and l.counts_for_completion');
  definition := replace(definition, 'candidate_ids as materialized (',
    'candidate_ids as materialized (
      select e.card_id from public.catalogue_event_binder_links e where e.binder_key=chosen
      union');
  definition := replace(definition, 'select distinct l.card_id,l.display_name as license from public.catalogue_binder_links l',
    'select distinct l.card_id,l.display_name as license,l.counts_for_completion from public.catalogue_binder_links l');
  definition := replace(definition, 'select c.card_id,c.franchise from public.card_franchises c',
    'select c.card_id,c.franchise,c.counts_for_completion from public.catalogue_legacy_binder_links c');
  definition := replace(definition, 'count(distinct card_id)::integer as total from members',
    '(count(distinct card_id) filter (where counts_for_completion))::integer as total from members');
  definition := replace(definition, '(select distinct card_id from members)',
    '(select distinct card_id from members where counts_for_completion)');
  if definition=original or strpos(definition, 'filter (where counts_for_completion))::integer as total from members')=0
    or strpos(definition, 'e.binder_key=chosen')=0 then
    raise exception 'EVENT_BINDER_RANKING_PATCH_MISSING';
  end if;
  execute definition;

  original := replace(pg_get_functiondef('public.get_ranking_license_choices(text,text,text,boolean,integer,integer)'::regprocedure), chr(13), '');
  definition := replace(original, 'select binder_key,display_name as license,card_id,category,source_license',
    'select binder_key,display_name as license,card_id,category,source_license,counts_for_completion');
  definition := replace(definition, 'select f.franchise,f.franchise,f.card_id,c.categorie,f.franchise
      from public.card_franchises f join public.cards c on c.id=f.card_id',
    'select f.franchise,f.franchise,f.card_id,f.categorie,f.franchise,f.counts_for_completion
      from public.catalogue_legacy_binder_links f');
  definition := replace(definition, 'count(distinct card_id) total',
    'count(distinct card_id) filter (where counts_for_completion) total');
  if definition=original or strpos(definition, 'f.franchise,f.counts_for_completion')=0 then
    raise exception 'EVENT_BINDER_RANKING_CHOICES_PATCH_MISSING';
  end if;
  execute definition;
end
$rankings$;

-- Both cached and live reads must change at commit. The normal cache job
-- rebuilds the projection and score cache on the new version.
update public.catalogue_links_cache_state set version=version+1 where singleton;

notify pgrst, 'reload schema';
commit;

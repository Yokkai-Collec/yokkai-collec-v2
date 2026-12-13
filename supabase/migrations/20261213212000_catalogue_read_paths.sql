begin;
set local lock_timeout='2s';
-- Keep both signatures and the live catalogue fallback. Avoid planning the
-- full source views (including recursive mappings) on every cache hit.
do $upgrade$
declare fn regprocedure; def text; fast text; original text; preference text;
begin
  foreach fn in array array[
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer)'::regprocedure,
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer,boolean)'::regprocedure
  ] loop
    def:=pg_get_functiondef(fn);
    original:=substring(def from strpos(def,'  return (') for strpos(def,'end $function$')-strpos(def,'  return ('));
    if strpos(original,'pop_preferences as materialized')=0 or strpos(original,'public.catalogue_binder_totals t')=0
       or strpos(def,'public.can_view_collection')=0 then raise exception 'Unexpected album query %',fn; end if;
    fast:=replace(replace(replace(original,'public.catalogue_binder_links ','public.catalogue_binder_links_cache '),
      'public.catalogue_binder_names ','public.catalogue_binder_names_cache '),
      'public.catalogue_binder_totals ','public.catalogue_binder_totals_cache ');
    -- Equivalent to canonical_binder_key: a direct merge wins over a
    -- license redirect and the optional merge of its destination.
    preference:=$old$select p.user_id,public.canonical_binder_key(p.binder_key) as key,
      p.binder_key as original,p.favorite,p.license_favorite from public.binder_favorite_preferences p where viewer=owner_id$old$;
    if strpos(fast,preference)=0 then raise exception 'Unexpected preferences %',fn; end if;
    fast:=replace(fast,preference,$new$
      select p.user_id,coalesce(d.dest,m.dest,'series:'||r.binder_id::text,p.binder_key) as key,
        p.binder_key as original,p.favorite,p.license_favorite
      from public.binder_favorite_preferences p
      left join public.anime_license_key_redirects r on r.old_key=p.binder_key and (select licensed from settings)
      left join merged_keys d on d.old_key=p.binder_key
      left join merged_keys m on m.old_key='series:'||r.binder_id::text
      where viewer=owner_id$new$);
    fast:=replace(fast,'pop_preferences as materialized (',$new$merged_keys as materialized (
      select m.old_key,'series:'||g.id::text dest from public.catalogue_binder_group_merges m
      join public.catalogue_binder_groups g on g.id=m.group_id and g.enabled
    ), pop_preferences as materialized ($new$);
    execute replace(def,original,'  if (select version=built_version from public.catalogue_links_cache_state where singleton) then '||
      fast||'  end if;'||chr(10)||original);
  end loop;
end $upgrade$;

-- Resolve only requested card IDs against the indexed catalogue if current.
CREATE OR REPLACE FUNCTION public.get_card_binder_metadata(p_card_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if coalesce(cardinality(p_card_ids),0) not between 1 and 500 then return '[]'::jsonb; end if;
  if (select version=built_version from public.catalogue_links_cache_state where singleton) then
    return (
with links as materialized (
  select l.card_id, l.binder_key, l.display_name, l.origin, l.series_binder_id, l.counts_for_completion
  from public.catalogue_binder_links_cache l
  where cardinality(p_card_ids) between 1 and 500
    and l.card_id = any(p_card_ids)
), aliases as materialized (
  select a.binder_id, jsonb_agg(a.alias order by a.alias) as names
  from public.active_binder_aliases a
  join (select distinct series_binder_id from links) wanted
    on wanted.series_binder_id = a.binder_id
  group by a.binder_id
)
select coalesce(jsonb_agg(to_jsonb(result)), '[]'::jsonb) from (
  select l.card_id, jsonb_agg(distinct jsonb_build_object(
    'key', l.binder_key, 'name', l.display_name, 'origin', l.origin, 'countsForCompletion', l.counts_for_completion,
    'searchNames', coalesce(a.names, '[]'::jsonb)
  )) as binders
  from links l left join aliases a on a.binder_id = l.series_binder_id
  group by l.card_id
) result
    );
  end if;
  return (
with links as materialized (
  select l.card_id, l.binder_key, l.display_name, l.origin, l.series_binder_id, l.counts_for_completion
  from public.catalogue_binder_links l
  where cardinality(p_card_ids) between 1 and 500
    and l.card_id = any(p_card_ids)
), aliases as materialized (
  select a.binder_id, jsonb_agg(a.alias order by a.alias) as names
  from public.active_binder_aliases a
  join (select distinct series_binder_id from links) wanted
    on wanted.series_binder_id = a.binder_id
  group by a.binder_id
)
select coalesce(jsonb_agg(to_jsonb(result)), '[]'::jsonb) from (
  select l.card_id, jsonb_agg(distinct jsonb_build_object(
    'key', l.binder_key, 'name', l.display_name, 'origin', l.origin, 'countsForCompletion', l.counts_for_completion,
    'searchNames', coalesce(a.names, '[]'::jsonb)
  )) as binders
  from links l left join aliases a on a.binder_id = l.series_binder_id
  group by l.card_id
) result
  );
end;
$function$;
commit;

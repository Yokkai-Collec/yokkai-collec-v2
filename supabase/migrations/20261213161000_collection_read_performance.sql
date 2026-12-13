begin;
set local lock_timeout='2s';

-- Reuse the same grouping as the existing score worker. Store uncapped
-- copies separately from the capped points and distinct variant totals.
alter table public.collection_scores add column card_counts jsonb;
create function public.collection_score_with_counts(p_user_ids uuid[])
returns table (user_id uuid, score bigint, unique_variants bigint,
  infinity_variants bigint, shiny_variants bigint, card_counts jsonb)
language sql
stable
set search_path = ''
as $$
  with variants as (
    select owned.user_id,owned.card_id,c.rarete_base::text rarity,
      case when c.rarete_base='SSR' and (owned.is_evolved or owned.is_shiny) then 'infinity'
        when c.rarete_base='LR' and owned.is_evolved then 'infinity'
        when c.rarete_base='LR' and owned.is_shiny then 'shiny'
        else 'standard' end variant,
      count(*) copies
    from public.user_cards owned join public.cards c on c.id=owned.card_id
    where p_user_ids is null or owned.user_id=any(p_user_ids)
    group by owned.user_id,owned.card_id,c.rarete_base,variant
  ), values_per_variant as (
    select variants.*,case
      when rarity='LR' and variant='shiny' then 50000
      when rarity='LR' and variant='infinity' then 18000
      when rarity='SSR' and variant='infinity' then 6000
      when rarity='LR' then 5000 when rarity='SSR' then 1000
      when rarity='SR' then 100 when rarity='R' then 25 else 5 end base_points
    from variants
  ), scored as (
    select values_per_variant.*,base_points*(5+least(copies-1,4))/5 points
    from values_per_variant
  )
  select s.user_id,coalesce(sum(s.points),0)::bigint,count(s.card_id),
    count(s.card_id) filter(where s.variant='infinity'),
    count(s.card_id) filter(where s.variant='shiny')
    ,jsonb_build_object(
      'sr',coalesce(sum(s.copies) filter(where s.rarity='SR'),0),
      'ssr',coalesce(sum(s.copies) filter(where s.rarity='SSR'),0),
      'lr',coalesce(sum(s.copies) filter(where s.rarity='LR'),0),
      'infinity',coalesce(sum(s.copies) filter(where s.variant='infinity'),0),
      'shiny',coalesce(sum(s.copies) filter(where s.variant='shiny'),0))
  from scored s group by s.user_id;
$$;
revoke all on function public.collection_score_with_counts(uuid[]) from public, anon, authenticated, service_role;


create or replace function public.collection_score_totals(p_user_ids uuid[])
returns table(user_id uuid,score bigint,unique_variants bigint,infinity_variants bigint,shiny_variants bigint)
language sql stable set search_path='' as $$
  select user_id,score,unique_variants,infinity_variants,shiny_variants
  from public.collection_score_with_counts(p_user_ids);
$$;

-- Backfill at most 25 existing players per tick without a blocking rebuild.
create or replace function public.fold_collection_score_changes() returns void
language plpgsql set search_path='' as $$

declare changed uuid[];
begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then
    return;
  end if;
  with removed as (
    delete from public.collection_score_changes returning user_id
  ) select array_agg(distinct removed.user_id) into changed from removed;
  changed := changed || array(select user_id from public.collection_scores
    where card_counts is null order by user_id limit 25);
  if cardinality(changed)=0 then return; end if;
  delete from public.collection_scores s where s.user_id = any(changed);
  insert into public.collection_scores
    select t.* from public.collection_score_with_counts(changed) t
    where exists(select 1 from auth.users u where u.id = t.user_id);
end;
$$;

create or replace function public.get_collection_leaderboard(p_offset integer,p_limit integer,p_query text,p_friends_only boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$

declare result jsonb;
begin
  perform public.assert_player_not_banned();
  result:=public.leaderboard_collection_without_styles(p_offset,p_limit,p_query,p_friends_only);
  result := public.with_leaderboard_history(result,'collection'); return result||jsonb_build_object('profileStyles',coalesce((
    select jsonb_object_agg(item->>'userId',public.billing_profile_cosmetics((item->>'userId')::uuid))
    from jsonb_array_elements(result->'entries') item
  ),'{}'::jsonb),'cardCounts',coalesce((
    with targets as materialized (
      select (item->>'userId')::uuid user_id from jsonb_array_elements(result->'entries') item
      union select auth.uid()
    ), cached as materialized (
      select s.user_id,s.card_counts from public.collection_scores s join targets using(user_id)
      where s.card_counts is not null and not exists(
        select 1 from public.collection_score_changes d where d.user_id=s.user_id)
    ), live as (
      select user_id,card_counts from public.collection_score_with_counts(
        array(select user_id from targets except select user_id from cached))
    )
    select jsonb_object_agg(t.user_id,coalesce(c.card_counts,l.card_counts,
      '{"sr":0,"ssr":0,"lr":0,"infinity":0,"shiny":0}'::jsonb))
    from targets t left join cached c using(user_id) left join live l using(user_id)
  ),'{}'::jsonb));
end;
$$;

-- Resolve display names once per batch, retaining editorial redirects,
-- entitlement checks and the visibility rule for featured folders.
create function public.get_collection_cover_assets(p_owner_id uuid,p_target_keys text[]) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid(); owner_id uuid:=coalesce(p_owner_id,auth.uid());
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_target_keys is null or cardinality(p_target_keys)>200 or array_position(p_target_keys,null) is not null
    or exists(select 1 from unnest(p_target_keys) k where length(k)>300)
    then raise exception 'COLLECTION_COVER_INVALID'; end if;
  if not public.can_view_collection(viewer,owner_id) then raise exception 'PROFILE_PRIVATE'; end if;
  if not public.billing_has_game_pro(owner_id) or not exists(
      select 1 from public.collection_covers where user_id=owner_id)
    then return '{}'::jsonb; end if;
  return (
    with names as materialized (
      select display_name,min(binder_key) as target from public.catalogue_binder_links
      where display_name=any(p_target_keys) and left(display_name,7)<>'folder:'
        and exists(select from unnest(p_target_keys) k where left(k,7)<>'folder:')
      group by display_name
    ), resolved as materialized (
      select k,case when left(k,7)='folder:' then k
        else public.canonical_binder_key(coalesce(n.target,k)) end target
      from (select distinct unnest(p_target_keys) k) keys left join names n on n.display_name=k
    )
    select jsonb_build_object('images',coalesce(jsonb_object_agg(r.k,c.media_url),'{}'::jsonb),
      'frames',coalesce(jsonb_object_agg(r.k,c.frame),'{}'::jsonb))
    from resolved r join public.collection_covers c on c.user_id=owner_id and c.target_key=r.target
    where left(c.target_key,7)<>'folder:' or exists(select 1 from public.license_folders f
      where f.user_id=owner_id and 'folder:'||f.id::text=c.target_key and (viewer=owner_id or f.featured))
  );
end;
$$;
revoke all on function public.get_collection_cover_assets(uuid,text[]) from public,anon,authenticated,service_role;
grant execute on function public.get_collection_cover_assets(uuid,text[]) to authenticated;
commit;

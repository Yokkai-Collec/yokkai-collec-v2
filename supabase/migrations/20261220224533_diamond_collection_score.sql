begin;
set local lock_timeout='3s';
do $$ begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then
    raise exception 'Collection fold running, retry deployment';
  end if;
end $$;

-- The live inventory deltas and the scheduled fold must assign the same key.
-- A historical SSR marked shiny is still just an Infinity.
create function public.collection_score_variant(rarity text, shiny boolean, evolved boolean)
returns text language sql immutable parallel safe as $$
  select case
    when rarity='SSR' and (shiny or evolved) then 'infinity'
    when rarity='LR' and shiny and evolved then 'shiny_infinity'
    when rarity='LR' and evolved then 'infinity'
    when rarity='LR' and shiny then 'shiny'
    else 'standard' end
$$;

create function public.collection_variant_points(rarity text, variant text)
returns integer language sql immutable parallel safe as $$
  select case
    when rarity='LR' and variant='shiny_infinity' then 180000
    when rarity='LR' and variant='shiny' then 50000
    when rarity='LR' and variant='infinity' then 18000
    when rarity='SSR' and variant='infinity' then 6000
    when rarity='LR' then 5000 when rarity='SSR' then 1000
    when rarity='SR' then 100 when rarity='R' then 25 else 5 end
$$;
revoke all on function public.collection_score_variant(text,boolean,boolean),
  public.collection_variant_points(text,text) from public,anon,authenticated,service_role;

create or replace function public.collection_score_details(p_user_ids uuid[])
returns table (user_id uuid, score bigint, unique_variants bigint,
  infinity_variants bigint, shiny_variants bigint, card_counts jsonb, score_breakdown jsonb)
language sql
stable
set search_path = ''
as $$
  with variants as (
    select owned.user_id,owned.card_id,c.rarete_base::text rarity,
      public.collection_score_variant(c.rarete_base::text,owned.is_shiny,owned.is_evolved) variant,
      count(*) copies
    from public.user_cards owned join public.cards c on c.id=owned.card_id
    where p_user_ids is null or owned.user_id=any(p_user_ids)
    group by owned.user_id,owned.card_id,c.rarete_base,variant
  ), values_per_variant as (
    select variants.*,public.collection_variant_points(rarity,variant) base_points
    from variants
  ), scored as (
    select values_per_variant.*,base_points*(5+least(copies-1,4))/5 points
    from values_per_variant
  ), breakdown as (
    select user_id,rarity,variant,sum(points)::bigint points,count(*) unique_variants,
      sum(copies)::bigint copies,sum(points-base_points)::bigint duplicate_points
    from scored group by user_id,rarity,variant
  ), details as (
    select user_id,jsonb_agg(jsonb_build_object(
        'rarity',rarity,'variant',variant,'points',points,'uniqueVariants',unique_variants,
        'copies',copies,'duplicatePoints',duplicate_points
      ) order by points desc,rarity,variant) value
    from breakdown group by user_id
  )
  select s.user_id,coalesce(sum(s.points),0)::bigint,count(s.card_id),
    count(s.card_id) filter(where s.variant in ('infinity','shiny_infinity')),
    count(s.card_id) filter(where s.variant in ('shiny','shiny_infinity'))
    ,jsonb_build_object(
      'sr',coalesce(sum(s.copies) filter(where s.rarity='SR'),0),
      'ssr',coalesce(sum(s.copies) filter(where s.rarity='SSR'),0),
      'lr',coalesce(sum(s.copies) filter(where s.rarity='LR'),0),
      'infinity',coalesce(sum(s.copies) filter(where s.variant in ('infinity','shiny_infinity')),0),
      'shiny',coalesce(sum(s.copies) filter(where s.variant in ('shiny','shiny_infinity')),0))
    ,(select d.value from details d where d.user_id=s.user_id)
  from scored s group by s.user_id;
$$;
create or replace function public.collection_score_with_counts(p_user_ids uuid[])
returns table (user_id uuid, score bigint, unique_variants bigint,
  infinity_variants bigint, shiny_variants bigint, card_counts jsonb)
language sql stable set search_path='' as $$
  select user_id,score,unique_variants,infinity_variants,shiny_variants,card_counts
  from public.collection_score_details(p_user_ids)
$$;

-- Keep the existing per-variant cache and inventory deltas intact. A frame belongs
-- to the player, and can change without any write to user_cards. Apply the bonus
-- once per catalogue card before ranking, filtering and pagination.
create index binder_prestige_diamond_owners on public.binder_prestige(user_id,master_card)
  include(binder_key) where stage=3 and master_card is not null;

CREATE OR REPLACE FUNCTION public.leaderboard_collection_without_styles(p_offset integer, p_limit integer, p_query text, p_friends_only boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  viewer uuid:=auth.uid(); result jsonb;
  diamond_points constant integer:=30000;
  page_offset integer:=greatest(0,least(coalesce(p_offset,0),1000000));
  page_size integer:=greatest(1,least(coalesce(p_limit,100),100));
  search_query text:=left(btrim(coalesce(p_query,'')),64);
  friends_only boolean:=coalesce(p_friends_only,false);
begin
  if viewer is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  perform public.assert_player_not_banned();
  if not exists(select 1 from public.user_profiles where user_id=viewer)
    or exists(select 1 from public.account_deletion_log where user_id=viewer)
    then raise exception 'PROFILE_MISSING' using errcode='P0001'; end if;

  with players as materialized (
    select p.user_id,p.pseudo,p.avatar_url,p.is_public,
      exists(select 1 from public.friendships f where f.status='accepted' and
        ((f.user_id=viewer and f.friend_id=p.user_id) or (f.friend_id=viewer and f.user_id=p.user_id))) is_friend
    from public.user_profiles p join auth.users u on u.id=p.user_id
    where (p.is_public or p.user_id=viewer)
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
      and not exists(select 1 from public.account_deletion_log d where d.user_id=p.user_id)
  ), dirty as materialized (
    select c.user_id,bool_and(c.edits is not null) and c.user_id<>viewer as incremental
    from public.collection_score_changes c group by c.user_id
  ), edits as materialized (
    select c.user_id,(item->>0)::uuid card_id,(item->>1)::boolean shiny,
      (item->>2)::boolean evolved,(item->>3)::int delta
    from public.collection_score_changes c join dirty d using(user_id)
    cross join lateral jsonb_array_elements(c.edits) item where d.incremental
  ), variants as materialized (
    select e.user_id,e.card_id,c.rarete_base::text rarity,
      public.collection_score_variant(c.rarete_base::text,e.shiny,e.evolved) variant, sum(e.delta) delta
    from edits e left join public.cards c on c.id=e.card_id
    group by e.user_id,e.card_id,c.rarete_base,variant having sum(e.delta)<>0
  ), copies as materialized (
    -- Read only changed (owner, card) pairs via the inventory index.
    select v.*,n.after_count,n.after_count-v.delta before_count,
      public.collection_variant_points(v.rarity,v.variant) points
    from variants v cross join lateral (
      select count(*) after_count from public.user_cards u
      where u.user_id=v.user_id and u.card_id=v.card_id and v.variant=public.collection_score_variant(v.rarity,u.is_shiny,u.is_evolved)
    ) n
  ), rebuild as materialized (
    select user_id from dirty where not incremental
    union select user_id from copies where rarity is null or before_count<0
  ), adjustments as materialized (
    -- First copy earns full points, only the next four add 20% each.
    select user_id,sum(points * (
        case when after_count=0 then 0 else 4+least(after_count,5) end -
        case when before_count=0 then 0 else 4+least(before_count,5) end
      )/5)::bigint as score,
      sum(gain) as unique_variants,
      sum(gain) filter(where variant in ('infinity','shiny_infinity')) as infinity_variants,
      sum(gain) filter(where variant in ('shiny','shiny_infinity')) as shiny_variants
    from (select *,(after_count>0)::int-(before_count>0)::int gain from copies) x group by user_id
  ), scores as materialized (
    select coalesce(s.user_id,a.user_id) user_id,
      coalesce(s.score,0)+coalesce(a.score,0) score,
      coalesce(s.unique_variants,0)+coalesce(a.unique_variants,0) unique_variants,
      coalesce(s.infinity_variants,0)+coalesce(a.infinity_variants,0) infinity_variants,
      coalesce(s.shiny_variants,0)+coalesce(a.shiny_variants,0) shiny_variants,
      case when s.user_id=viewer then s.score_breakdown end as details
    from public.collection_scores s full join adjustments a using(user_id)
    where not exists(select from rebuild r where r.user_id=coalesce(a.user_id,s.user_id))
    union all
    select l.user_id,l.score,l.unique_variants,l.infinity_variants,l.shiny_variants,l.score_breakdown
    from public.collection_score_details(array(select user_id from rebuild)) l
  ), diamonds as materialized (
    select b.user_id,count(distinct b.master_card) n
    from public.binder_prestige b
    join players p using(user_id)
    left join dirty d using(user_id)
    left join public.collection_scores cache using(user_id)
    left join public.catalogue_links_cache_state v on v.singleton
    left join public.catalogue_binder_totals_cache t on t.binder_key=b.binder_key
    where b.stage=3 and b.master_card is not null
      and exists(select from public.catalogue_binder_links l
        where l.binder_key=b.binder_key and l.card_id=b.master_card)
      and exists(select from public.user_cards u
        where u.user_id=b.user_id and u.card_id=b.master_card
          and public.diamond_eligible(u.rarity,u.is_shiny))
      -- Same freshness test as the album list. A stale catalogue, a player
      -- waiting for the next fold or a missing cache requires a live check.
      and case when d.user_id is null and v.version=v.built_version
                 and cache.binder_progress->>'version'=v.version::text and t.total is not null
        then t.total>0 and (cache.binder_progress->'counts'->>b.binder_key)::int=t.total
        else public.prestige_binder_complete(b.user_id,b.binder_key) end
    group by b.user_id
  ), totals as materialized (
    select p.user_id,p.pseudo,p.avatar_url,p.is_public,p.is_friend,
      coalesce(s.score,0)::bigint+coalesce(bonus.n,0)*diamond_points score,
      coalesce(bonus.n,0) diamond_count,coalesce(s.unique_variants,0)::bigint unique_variants,
      coalesce(s.infinity_variants,0)::bigint infinity_variants,
      coalesce(s.shiny_variants,0)::bigint shiny_variants
    from players p left join scores s on s.user_id=p.user_id
    left join diamonds bonus on bonus.user_id=p.user_id
  ), ranked as materialized (
    -- Competition ranking: 1, 2, 2, 4. Display order never breaks a score tie.
    select totals.*,rank() over(order by score desc) position,
      row_number() over(order by score desc,lower(pseudo),user_id) global_order
    from totals where is_public and score>0
  ), visible as materialized (
    select * from ranked r where not exists(select 1 from public.user_blocks b where b.blocker_id=viewer and b.blocked_id=r.user_id)
      and not exists(select 1 from public.user_blocks b where b.blocked_id=viewer and b.blocker_id=r.user_id)
      and (not friends_only or r.is_friend or r.user_id=viewer)
  ), eligible as materialized (
    select * from visible where
      (search_query<>'' and strpos(lower(pseudo),lower(search_query))>0)
      or (search_query='' and (friends_only or global_order<=100))
  ), page as (
    select * from eligible order by score desc,lower(pseudo),user_id
      offset page_offset limit page_size
  )
  select jsonb_build_object(
    'rulesVersion',2,'diamondPoints',diamond_points,'offset',page_offset,'limit',page_size,
    'query',search_query,'friendsOnly',friends_only,'topLimit',100,
    'total',(select count(*) from eligible),'rankedPlayers',(select count(*) from ranked),
    'entries',coalesce((select jsonb_agg(jsonb_build_object(
      'userId',user_id,'pseudo',pseudo,'avatarUrl',avatar_url,'position',position,
      'score',score,'diamondCount',diamond_count,'isFriend',is_friend,'uniqueVariants',unique_variants,
      'infinityVariants',infinity_variants,'shinyVariants',shiny_variants
    ) order by score desc,lower(pseudo),user_id) from page),'[]'::jsonb),
    'mine',(select jsonb_build_object('score',score,'diamondCount',diamond_count,'isPublic',is_public,
      'position',(select position from ranked where user_id=viewer),
      'uniqueVariants',unique_variants,'infinityVariants',infinity_variants,'shinyVariants',shiny_variants,
      'breakdown',coalesce((select details from scores where user_id=viewer),
        (select score_breakdown from public.collection_score_details(array[viewer])),'[]'::jsonb)
    ) from totals where user_id=viewer)
  ) into result;
  return result;
end; $function$
;

-- A cached Infinity may now be two variants. Include queued removals too,
-- so no incremental adjustment is applied to an old combined group.
insert into public.collection_score_changes(user_id)
select u.user_id from public.user_cards u join public.cards c on c.id=u.card_id
where c.rarete_base='LR' and u.is_evolved and u.is_shiny
union
select q.user_id from public.collection_score_changes q
where q.edits is not null and exists (
  select from jsonb_array_elements(q.edits) item
  where (item->>1)::boolean and (item->>2)::boolean
);
commit;

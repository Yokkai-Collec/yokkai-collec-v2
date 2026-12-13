begin;
set local lock_timeout='2s';
-- Do not overlap an older fold. Null edits mean a full, live recount.
do $$ begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then
    raise exception 'Collection fold running, retry deployment';
  end if;
end $$;
alter table public.collection_score_changes add column edits jsonb;
CREATE OR REPLACE FUNCTION public.log_collection_score_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if tg_table_name = 'cards' then
    insert into public.collection_score_changes (user_id)
      select distinct owned.user_id
      from new_rows n join old_rows o on o.id = n.id
        join public.user_cards owned on owned.card_id = n.id
      where n.rarete_base is distinct from o.rarete_base;
    -- The last copy can have been sold just before a catalogue correction.
    if exists(select from new_rows n join old_rows o using(id)
              where n.rarete_base is distinct from o.rarete_base) then
      insert into public.collection_score_changes(user_id)
        select distinct user_id from public.collection_score_changes where edits is not null;
    end if;
  elsif tg_op='INSERT' then
    insert into public.collection_score_changes(user_id,edits)
    select user_id,case when count(*)<=512 then
      jsonb_agg(jsonb_build_array(card_id,is_shiny,is_evolved,1)) end
    from new_rows group by user_id;
  elsif tg_op='DELETE' then
    insert into public.collection_score_changes(user_id,edits)
    select user_id,case when count(*)<=512 then
      jsonb_agg(jsonb_build_array(card_id,is_shiny,is_evolved,-1)) end
    from old_rows group by user_id;
  else
    insert into public.collection_score_changes(user_id,edits)
    select v.owner_id,case when count(*)<=512 then
      jsonb_agg(jsonb_build_array(v.card_id,v.shiny,v.evolved,v.delta)) end
    from new_rows n join old_rows o on o.id=n.id
    cross join lateral (values
      (o.user_id,o.card_id,o.is_shiny,o.is_evolved,-1),
      (n.user_id,n.card_id,n.is_shiny,n.is_evolved,1)
    ) v(owner_id,card_id,shiny,evolved,delta)
    where (n.user_id,n.card_id,n.is_shiny,n.is_evolved)
       is distinct from (o.user_id,o.card_id,o.is_shiny,o.is_evolved)
    group by v.owner_id;
  end if;
  return null;
end;
$function$;

-- The removal and the new baseline must see exactly the same snapshot.
-- Concurrent commits stay queued and must not also be in the baseline.
create or replace function public.fold_collection_score_changes() returns void
language plpgsql set search_path='' as $$
begin
  if not pg_try_advisory_xact_lock(hashtext('public.fold_collection_score_changes')) then return; end if;
  with removed as (delete from public.collection_score_changes returning user_id),
  version as materialized (
    select version::text revision from public.catalogue_links_cache_state where singleton and version=built_version
  ), changed as materialized (
    select user_id from removed union
    (select user_id from public.collection_scores
      where card_counts is null or score_breakdown is null or
        (exists(select from version) and binder_progress->>'version' is distinct from (select revision from version))
      order by user_id limit 25)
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
end;
$$;

CREATE OR REPLACE FUNCTION public.leaderboard_collection_without_styles(p_offset integer, p_limit integer, p_query text, p_friends_only boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  viewer uuid:=auth.uid(); result jsonb;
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
      case when c.rarete_base='SSR' and (e.evolved or e.shiny) then 'infinity'
        when c.rarete_base='LR' and e.evolved then 'infinity'
        when c.rarete_base='LR' and e.shiny then 'shiny'
        else 'standard' end variant, sum(e.delta) delta
    from edits e left join public.cards c on c.id=e.card_id
    group by e.user_id,e.card_id,c.rarete_base,variant having sum(e.delta)<>0
  ), copies as materialized (
    -- Read only changed (owner, card) pairs via the inventory index.
    select v.*,n.after_count,n.after_count-v.delta before_count,
      case when v.rarity='LR' and v.variant='shiny' then 50000
        when v.rarity='LR' and v.variant='infinity' then 18000
        when v.rarity='SSR' and v.variant='infinity' then 6000
        when v.rarity='LR' then 5000 when v.rarity='SSR' then 1000
        when v.rarity='SR' then 100 when v.rarity='R' then 25 else 5 end points
    from variants v cross join lateral (
      select count(*) after_count from public.user_cards u
      where u.user_id=v.user_id and u.card_id=v.card_id and v.variant=case
        when v.rarity='SSR' and (u.is_evolved or u.is_shiny) then 'infinity'
        when v.rarity='LR' and u.is_evolved then 'infinity'
        when v.rarity='LR' and u.is_shiny then 'shiny' else 'standard' end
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
      sum(gain) filter(where variant='infinity') as infinity_variants,
      sum(gain) filter(where variant='shiny') as shiny_variants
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
  ), totals as materialized (
    select p.user_id,p.pseudo,p.avatar_url,p.is_public,p.is_friend,
      coalesce(s.score,0)::bigint score,coalesce(s.unique_variants,0)::bigint unique_variants,
      coalesce(s.infinity_variants,0)::bigint infinity_variants,
      coalesce(s.shiny_variants,0)::bigint shiny_variants
    from players p left join scores s on s.user_id=p.user_id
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
    'rulesVersion',1,'offset',page_offset,'limit',page_size,
    'query',search_query,'friendsOnly',friends_only,'topLimit',100,
    'total',(select count(*) from eligible),'rankedPlayers',(select count(*) from ranked),
    'entries',coalesce((select jsonb_agg(jsonb_build_object(
      'userId',user_id,'pseudo',pseudo,'avatarUrl',avatar_url,'position',position,
      'score',score,'isFriend',is_friend,'uniqueVariants',unique_variants,
      'infinityVariants',infinity_variants,'shinyVariants',shiny_variants
    ) order by score desc,lower(pseudo),user_id) from page),'[]'::jsonb),
    'mine',(select jsonb_build_object('score',score,'isPublic',is_public,
      'position',(select position from ranked where user_id=viewer),
      'uniqueVariants',unique_variants,'infinityVariants',infinity_variants,'shinyVariants',shiny_variants,
      'breakdown',coalesce((select details from scores where user_id=viewer),
        (select score_breakdown from public.collection_score_details(array[viewer])),'[]'::jsonb)
    ) from totals where user_id=viewer)
  ) into result;
  return result;
end; $function$
;
commit;

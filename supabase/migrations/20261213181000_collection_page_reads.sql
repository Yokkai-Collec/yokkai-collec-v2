begin;
set local lock_timeout='2s';
-- Serialize only requested copies, after filtering and page selection.
create function public.collection_page_copy(x public.user_cards,c public.cards)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('instanceId',x.id,'id',x.card_id,'name',c.nom,'category',c.categorie,
      'anime',nullif(c.franchise,''),'rarity',c.rarete_base,'image',coalesce(nullif(x.custom_image_url,''),c.image_url),
      'catalogueImage',c.image_url,'customImageUrl',x.custom_image_url,'obtainedAt',x.date_obtention,
      'shiny',x.is_shiny,'isEvolved',x.is_evolved,'isFirstOwner',x.is_first_owner,'locked',x.is_locked,
      'folderId',x.folder_id,'frozen',exists(select 1 from public.auctions a
        where a.card_instance_id=x.id and a.seller_id=x.user_id and a.status='active'),'christmasEffectDisabled',x.christmas_effect_disabled)
$$;
revoke all on function public.collection_page_copy(public.user_cards,public.cards) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.get_collection_group_copies(p_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player uuid:=auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if p_key is null or p_key !~ '^[0-9a-f-]{36}:(C|R|SR|SSR|LR):(normal|shiny|evolved)$'
    then raise exception 'COLLECTION_PAGE_INVALID' using errcode='P0001'; end if;
  -- Filter by the indexed pair before sorting copies of this one variant.
  if split_part(p_key,':',1) !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(public.collection_page_copy(x,c)
      order by date_trunc('milliseconds',x.date_obtention) desc,x.id::text collate "C")
    from public.user_cards x join public.cards c on c.id=x.card_id
    where x.user_id=player and x.card_id=split_part(p_key,':',1)::uuid
      and x.card_id::text||':'||c.rarete_base::text||':'||case when x.is_evolved then 'evolved' when x.is_shiny and c.rarete_base<>'LR' then 'shiny' else 'normal' end=p_key),'[]'::jsonb);
end; $function$;

CREATE OR REPLACE FUNCTION public.get_collection_groups_page(p_query text DEFAULT ''::text, p_categories text[] DEFAULT NULL::text[], p_rarities text[] DEFAULT NULL::text[], p_shiny_only boolean DEFAULT false, p_folder text DEFAULT NULL::text, p_auction_only boolean DEFAULT false, p_locked_only boolean DEFAULT false, p_sort text DEFAULT 'rarity'::text, p_after text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 24, p_duplicates_only boolean DEFAULT false, p_cosmetic_id text DEFAULT NULL::text, p_cosmetic_equipped_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player uuid:=auth.uid(); page_size integer:=least(60,greatest(1,coalesce(p_limit,24))); result jsonb;
terms text[]:=array(select term from unnest(regexp_split_to_array(
  lower(btrim(regexp_replace(coalesce(p_query,''),'[,%()]',' ','g'))),'\s+')) term where term<>'');
begin
  if player is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if coalesce(p_sort,'') not in ('rarity','recent','oldest','name') or char_length(coalesce(p_query,''))>200
    or coalesce(p_offset,0)<0 then raise exception 'COLLECTION_PAGE_INVALID' using errcode='P0001'; end if;
  if p_cosmetic_id is not null and not exists (
    select 1 from public.card_cosmetic_offers
    where id = p_cosmetic_id and kind in ('animation', 'filter')
  ) then raise exception 'COLLECTION_PAGE_INVALID' using errcode='P0001'; end if;
  with copies as (
    select uc.id,uc.card_id,uc.date_obtention,uc.is_shiny,uc.is_evolved,uc.is_first_owner,uc.is_locked,
      uc.folder_id,uc.custom_image_url,uc.christmas_effect_disabled,c.nom,c.categorie,c.franchise,c.rarete_base,c.image_url,
      exists(select 1 from public.auctions a where a.card_instance_id=uc.id and a.seller_id=player and a.status='active') frozen,
      case c.rarete_base::text when 'LR' then 0 when 'SSR' then 1 when 'SR' then 2 when 'R' then 3 else 4 end rarity_rank,
      case when uc.is_shiny then 0 else 1 end shiny_rank,
      floor(extract(epoch from date_trunc('milliseconds',uc.date_obtention))*1000)::bigint obtained_ms
    from public.user_cards uc join public.cards c on c.id=uc.card_id
    where uc.user_id=player
  ), filtered as (
    select * from copies x
    where not exists(select 1 from unnest(terms) term where not (
        position(term in lower(x.nom))>0
        or position(term in lower(coalesce(x.franchise,'')))>0
        or exists(
          select 1 from public.card_franchises links
          where links.card_id=x.card_id
            and position(term in lower(links.franchise))>0
        )))
      and (coalesce(cardinality(p_categories),0)=0 or x.categorie=any(p_categories))
      and (coalesce(cardinality(p_rarities),0)=0 or x.rarete_base::text=any(p_rarities))
      and (not coalesce(p_shiny_only,false) or x.is_shiny or x.is_evolved)
      and (p_folder is null or (p_folder='unfiled' and x.folder_id is null and not exists(select 1 from public.license_folder_cards fc join public.license_folders f on f.id=fc.folder_id where f.user_id=player and fc.card_id=x.card_id)) or x.folder_id::text=p_folder or exists(select 1 from public.license_folder_cards fc join public.license_folders f on f.id=fc.folder_id where f.user_id=player and fc.folder_id::text=p_folder and fc.card_id=x.card_id))
      and (not coalesce(p_auction_only,false) or x.frozen)
      and (not coalesce(p_locked_only,false) or x.is_locked)
  )
  , positions as (
  select x.id,x.rarete_base,x.is_evolved,x.obtained_ms,x.card_id::text||':'||x.rarete_base::text||':'||case when x.is_evolved then 'evolved' when x.is_shiny and x.rarete_base<>'LR' then 'shiny' else 'normal' end as group_key,
    row_number() over (order by
      case p_sort when 'recent' then -x.obtained_ms when 'oldest' then x.obtained_ms end,
      case when p_sort='name' then x.nom collate public.yk_card_name end,
      x.rarity_rank, x.shiny_rank,
      case when p_sort is distinct from 'name' then x.nom collate public.yk_card_name end,
      x.id::text collate "C") as global_rank,
    x.id::text collate "C" as tie
  from filtered x
  ), ranked as materialized (
    select * from positions r
    where (not coalesce(p_duplicates_only,false) or r.group_key in (
      select u.card_id::text||':'||c.rarete_base::text||':'||
        case when u.is_evolved then 'evolved' when u.is_shiny and c.rarete_base<>'LR' then 'shiny' else 'normal' end
      from public.user_cards u join public.cards c on c.id=u.card_id
      where u.user_id=player
      group by 1
      having count(*)>1))
      and case
        when p_cosmetic_id is null then true
        when p_cosmetic_equipped_only then exists (
          select 1 from public.card_cosmetic_equipment e
          where e.user_id = player and e.card_id = r.id
            and e.cosmetic_id = p_cosmetic_id
        )
        else public.can_equip_card_cosmetic(
          p_cosmetic_id, r.rarete_base, r.is_evolved
        )
      end
  ), groups as (
    select group_key, min(global_rank) position
    from ranked group by group_key
  ), ordered as (
    select group_key, row_number() over (order by position) n from groups
  ), start as (
    select coalesce((select n from ordered where group_key=p_after),
      case when p_after is null then coalesce(p_offset,0) else 0 end) n
  ), page as (
    select * from ordered where n>(select n from start) order by n limit page_size+1
  ), visible as materialized (
    select * from page order by n limit page_size
  ), details as materialized (
    select v.group_key,v.n,jsonb_agg(public.collection_page_copy(u,c)
      order by r.obtained_ms desc,r.tie) copies
    from visible v join ranked r using(group_key)
    join public.user_cards u on u.id=r.id and u.user_id=player
    join public.cards c on c.id=u.card_id
    group by v.group_key,v.n
  )
  select jsonb_build_object(
    'total',(select count(*) from ordered),
    'offset',(select n from start),
    -- firstOwner covers every copy of the group, whatever the filters.
    'groups',coalesce((select jsonb_agg(jsonb_build_object('key',group_key,'copies',copies,
      'firstOwner',exists(select 1 from public.user_cards u join public.cards c on c.id=u.card_id
        where u.user_id=player and u.card_id=split_part(group_key,':',1)::uuid and c.rarete_base='LR' and u.is_first_owner
          and case split_part(group_key,':',3) when 'evolved' then u.is_evolved
            when 'shiny' then u.is_shiny and not u.is_evolved else (c.rarete_base='LR' or not u.is_shiny) and not u.is_evolved end)) order by n)
      from details p),'[]'::jsonb),
    'next',case when (select count(*) from page)>page_size
      then (select group_key from page order by n offset page_size-1 limit 1) end)
  into result;
  return result;
end; $function$
;

CREATE OR REPLACE FUNCTION public.get_collection_counts()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player uuid:=auth.uid(); result jsonb;
begin
  if player is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  with memberships as materialized (
    select fc.folder_id,fc.card_id from public.license_folder_cards fc
    join public.license_folders f on f.id=fc.folder_id where f.user_id=player
  ), copies as (
    select (uc.card_id::text||':'||c.rarete_base::text||':'||case when uc.is_evolved then 'evolved' when uc.is_shiny and c.rarete_base<>'LR' then 'shiny' else 'normal' end) group_key,
      c.rarete_base::text rarity, c.categorie, uc.is_locked, uc.folder_id, uc.card_id,
      exists(select 1 from public.auctions a where a.card_instance_id=uc.id and a.seller_id=player and a.status='active') frozen
    from public.user_cards uc join public.cards c on c.id=uc.card_id where uc.user_id=player
  )
  select jsonb_build_object(
    'copies',(select count(*) from copies),
    'groups',(select count(distinct group_key) from copies),
    'rarities',coalesce((select jsonb_object_agg(rarity,n) from (select rarity,count(distinct group_key) n from copies group by rarity) r),'{}'::jsonb),
    'categories',coalesce((select jsonb_object_agg(categorie,n) from (select categorie,count(distinct group_key) n from copies group by categorie) r),'{}'::jsonb),
    'frozen',(select count(distinct group_key) from copies where frozen),
    'locked',(select count(distinct group_key) from copies where is_locked),
    'unfiled',(select count(distinct group_key) from copies cp where folder_id is null and not exists(select 1 from memberships m where m.card_id=cp.card_id)),
    'folders',coalesce((select jsonb_object_agg(folder_id,n) from (select folder_id,count(distinct group_key) n from (
      select folder_id,group_key from copies where folder_id is not null
      union all select m.folder_id,cp.group_key from memberships m join copies cp using(card_id)
    ) all_folders group by folder_id) r),'{}'::jsonb))
  into result;
  return result;
end; $function$
;

-- Keep competition ranks global. Resolve both directions of blocks in sets.
alter table public.collection_scores add column score_breakdown jsonb;
create function public.collection_score_details(p_user_ids uuid[])
returns table (user_id uuid, score bigint, unique_variants bigint,
  infinity_variants bigint, shiny_variants bigint, card_counts jsonb, score_breakdown jsonb)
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
    count(s.card_id) filter(where s.variant='infinity'),
    count(s.card_id) filter(where s.variant='shiny')
    ,jsonb_build_object(
      'sr',coalesce(sum(s.copies) filter(where s.rarity='SR'),0),
      'ssr',coalesce(sum(s.copies) filter(where s.rarity='SSR'),0),
      'lr',coalesce(sum(s.copies) filter(where s.rarity='LR'),0),
      'infinity',coalesce(sum(s.copies) filter(where s.variant='infinity'),0),
      'shiny',coalesce(sum(s.copies) filter(where s.variant='shiny'),0))
    ,(select d.value from details d where d.user_id=s.user_id)
  from scored s group by s.user_id;
$$;
revoke all on function public.collection_score_details(uuid[]) from public, anon, authenticated, service_role;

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
    -- Players whose cards changed since the last fold: scored live.
    select distinct c.user_id from public.collection_score_changes c
  ), scores as materialized (
    select s.user_id,s.score,s.unique_variants,s.infinity_variants,s.shiny_variants,
      case when s.user_id=viewer then s.score_breakdown end as details
    from public.collection_scores s
    where not exists(select 1 from dirty d where d.user_id=s.user_id)
    union all
    select l.user_id,l.score,l.unique_variants,l.infinity_variants,l.shiny_variants,
      case when l.user_id=viewer then l.score_breakdown end
    from public.collection_score_details(array(select d.user_id from dirty d)) l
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

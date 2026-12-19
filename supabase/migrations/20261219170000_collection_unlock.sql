begin;
set local lock_timeout = '3s';

-- Filter individual copies before grouping. Mixed groups count in both statuses.
drop function public.get_collection_groups_page(text,text[],text[],boolean,text,boolean,boolean,text,text,integer,integer,boolean,text,boolean);
CREATE OR REPLACE FUNCTION public.get_collection_groups_page(p_query text DEFAULT ''::text, p_categories text[] DEFAULT NULL::text[], p_rarities text[] DEFAULT NULL::text[], p_shiny_only boolean DEFAULT false, p_folder text DEFAULT NULL::text, p_auction_only boolean DEFAULT false, p_locked_only boolean DEFAULT false, p_sort text DEFAULT 'rarity'::text, p_after text DEFAULT NULL::text, p_offset integer DEFAULT 0, p_limit integer DEFAULT 24, p_duplicates_only boolean DEFAULT false, p_cosmetic_id text DEFAULT NULL::text, p_cosmetic_equipped_only boolean DEFAULT false, p_unlocked_only boolean DEFAULT false)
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
      and (not coalesce(p_unlocked_only,false) or not x.is_locked)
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
    'unlocked',(select count(distinct group_key) from copies where not is_locked),
    'unlockable',(select count(*) from copies where is_locked and not frozen),
    'unfiled',(select count(distinct group_key) from copies cp where folder_id is null and not exists(select 1 from memberships m where m.card_id=cp.card_id)),
    'folders',coalesce((select jsonb_object_agg(folder_id,n) from (select folder_id,count(distinct group_key) n from (
      select folder_id,group_key from copies where folder_id is not null
      union all select m.folder_id,cp.group_key from memberships m join copies cp using(card_id)
    ) all_folders group by folder_id) r),'{}'::jsonb))
  into result;
  return result;
end; $function$
;


revoke all on function public.get_collection_groups_page(text,text[],text[],boolean,text,boolean,boolean,text,text,integer,integer,boolean,text,boolean,boolean) from public, anon, authenticated, service_role;
grant execute on function public.get_collection_groups_page(text,text[],text[],boolean,text,boolean,boolean,text,text,integer,integer,boolean,text,boolean,boolean) to authenticated;

create or replace function public.get_collection_selection(p_filters jsonb default '{}'::jsonb, p_binder_key text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid(); f jsonb:=coalesce(p_filters,'{}'::jsonb);
  ordering text:=coalesce(f->>'sort','rarity'); chosen text;
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if ordering not in ('rarity','recent','oldest','name') or char_length(coalesce(f->>'query',''))>200
    or jsonb_typeof(f)<>'object' then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  if p_binder_key is not null then
    chosen:=public.canonical_binder_key(p_binder_key);
    if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$' then raise exception 'BINDER_KEY_REQUIRED'; end if;
  end if;
  if nullif(f->'cosmetic'->>'id','') is not null and not exists(
    select 1 from public.card_cosmetic_offers where id=f->'cosmetic'->>'id' and kind in ('animation','filter')
  ) then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  return (
    with duplicate_keys as materialized (
      select u.card_id::text||':'||c.rarete_base::text||':'||
        case when u.is_evolved then 'evolved' when u.is_shiny and c.rarete_base<>'LR' then 'shiny' else 'normal' end as key
      from public.user_cards u join public.cards c on c.id=u.card_id
      where u.user_id=player and coalesce((f->>'duplicatesOnly')::boolean,false)
      group by 1 having count(*)>1
    ), ranked as materialized (
      select r.* from public.collection_ranked_copies(player,coalesce(f->>'query',''),
        array(select jsonb_array_elements_text(f->'category')),array(select jsonb_array_elements_text(f->'rarity')),
        coalesce((f->>'shinyOnly')::boolean,false),nullif(f->>'folder',''),
        coalesce((f->>'auctionOnly')::boolean,false),coalesce((f->>'lockedOnly')::boolean,false),ordering) r
      where (not coalesce((f->>'duplicatesOnly')::boolean,false) or r.group_key in(select key from duplicate_keys))
        and (not coalesce((f->>'unlockedOnly')::boolean,false) or not (r.copy->>'locked')::boolean)
        and (chosen is null or exists(select 1 from public.catalogue_binder_links l
          where l.card_id=(r.copy->>'id')::uuid and l.binder_key=chosen))
        and case when nullif(f->'cosmetic'->>'id','') is null then true
          when coalesce((f->'cosmetic'->>'equippedOnly')::boolean,false) then exists(
            select 1 from public.card_cosmetic_equipment e where e.user_id=player
              and e.card_id=(r.copy->>'instanceId')::uuid and e.cosmetic_id=f->'cosmetic'->>'id')
          else public.can_equip_card_cosmetic(f->'cosmetic'->>'id',(r.copy->>'rarity')::public.card_rarity,(r.copy->>'isEvolved')::boolean) end
    ), grouped as (
      select group_key,min(global_rank) position,
        (array_agg(copy order by newest_rank))[1] - array['instanceId','obtainedAt','folderId','customImageUrl','isFirstOwner','shiny','isEvolved','locked','frozen','christmasEffectDisabled','image'] as card,
        jsonb_agg(jsonb_build_array(copy->'instanceId',copy->'obtainedAt',copy->'folderId',copy->'customImageUrl',
          copy->'isFirstOwner',copy->'shiny',copy->'isEvolved',copy->'locked',copy->'frozen',copy->'christmasEffectDisabled') order by newest_rank) copies
      from ranked group by group_key
    )
    select jsonb_build_object('groups',coalesce(jsonb_agg(jsonb_build_object('card',card,'copies',copies) order by position),'[]'::jsonb)) from grouped
  );
end; $$;

-- Only the reviewed copies can change. Never interpret missing IDs as all cards.
-- A stale count, a sold copy or an invalid selection rolls back the whole change.
create function public.unlock_collection_cards(p_expected_count bigint, p_card_instance_ids uuid[])
returns bigint language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  changed bigint;
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if coalesce(p_expected_count,0) <= 0 or
     coalesce(cardinality(p_card_instance_ids),0) <> p_expected_count or
     array_position(p_card_instance_ids,null) is not null
  then raise exception 'INVALID_CARD_SELECTION'; end if;

  -- Serialize in the same order as lock_collection_cards.
  perform uc.id from public.user_cards uc
    join unnest(p_card_instance_ids) as chosen(id) on chosen.id = uc.id
    where uc.user_id = player and uc.is_locked
    order by uc.id for update of uc;

  update public.user_cards uc set is_locked = false
    from unnest(p_card_instance_ids) as chosen(id)
    where uc.id = chosen.id and uc.user_id = player and uc.is_locked
      and not exists (
        select 1 from public.auctions a
        where a.card_instance_id = uc.id and a.status = 'active'
      );
  get diagnostics changed = row_count;
  if changed <> p_expected_count then raise exception 'LOCK_SELECTION_CHANGED'; end if;
  return changed;
end;
$$;
revoke all on function public.unlock_collection_cards(bigint,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.unlock_collection_cards(bigint,uuid[]) to authenticated;

notify pgrst,'reload schema';
commit;

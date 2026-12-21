begin;
set local lock_timeout='3s';

-- Keep the visitor projection separate from private inventory fields.
create function public.friend_collection_copy(u public.user_cards,c public.cards)
returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object(
    'instanceId',u.id,'id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,
    'rarity',c.rarete_base,'image',coalesce(u.custom_image_url,c.image_url),'catalogueImage',c.image_url,
    'customImageUrl',u.custom_image_url,'obtainedAt',u.date_obtention,'shiny',u.is_shiny,
    'isEvolved',u.is_evolved,'christmasEffectDisabled',u.christmas_effect_disabled,
    'isFirstOwner',u.is_first_owner,'locked',u.is_locked,'folderId',null,'frozen',false,
    'cosmetics',coalesce((select jsonb_object_agg(e.kind,e.cosmetic_id)
      from public.card_cosmetic_equipment e where e.user_id=u.user_id and e.card_id=u.id
        and e.kind in ('animation','filter','finish')),'{}'::jsonb))
$$;
revoke all on function public.friend_collection_copy(public.user_cards,public.cards) from public,anon,authenticated,service_role;

create function public.friend_collection_variant(r text, shiny boolean, evolved boolean)
returns text language sql immutable set search_path='' as $$
  select case when evolved then 'evolved' when shiny and r<>'LR' then 'shiny' else 'normal' end
$$;
revoke all on function public.friend_collection_variant(text,boolean,boolean) from public,anon,authenticated,service_role;

create function public.get_friend_collection_page(p_friend_id uuid,p_filters jsonb default '{}',
  p_offset integer default 0,p_limit integer default 36)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=auth.uid();
  ordering text:=coalesce(p_filters->>'sort','rarity');
  search text:=coalesce(p_filters->>'query','');
  cats text[]:=array(select jsonb_array_elements_text(p_filters->'category'));
  rarities text[]:=array(select jsonb_array_elements_text(p_filters->'rarity'));
  special boolean:=coalesce((p_filters->>'shinyOnly')::boolean,false);
  duplicates boolean:=coalesce((p_filters->>'duplicatesOnly')::boolean,false);
  terms text[];
  cached boolean;
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.can_view_collection(viewer,p_friend_id) is not true or public.users_blocked(viewer,p_friend_id) then raise exception 'PROFILE_PRIVATE'; end if;
  if ordering not in ('rarity','recent','oldest','name') or length(search)>200 or p_offset<0
    or p_limit is null or p_limit not between 1 and 60 then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  terms:=array(select word from unnest(regexp_split_to_array(lower(regexp_replace(search,'[,%()]',' ','g')),'\s+')) word where word<>'');
  select version=built_version into cached from public.catalogue_links_cache_state where singleton;
  return (
    with search_links as materialized (
      select l.card_id,t.word from (
        select card_id,display_name,series_binder_id from public.catalogue_binder_links_cache where cached
        union all
        select card_id,display_name,series_binder_id from public.catalogue_binder_links where cached is not true
      ) l left join public.active_binder_aliases a on a.binder_id=l.series_binder_id
      cross join unnest(terms) t(word)
      where position(t.word in lower(l.display_name))>0 or position(t.word in lower(a.alias))>0
    ), inventory as materialized (
      select u.card_id,c.rarete_base::text rarity,c.categorie category,c.nom,c.franchise,
        public.friend_collection_variant(c.rarete_base::text,u.is_shiny,u.is_evolved) variant,
        count(*) copies,count(*) filter(where u.is_shiny or u.is_evolved) specials,
        (array_agg(u.id order by
          case when ordering='recent' then date_trunc('milliseconds',u.date_obtention) end desc,
          case when ordering='oldest' then date_trunc('milliseconds',u.date_obtention) end,
          u.is_shiny desc,u.id) filter(where not special or u.is_shiny or u.is_evolved))[1] tie,
        bool_or(u.is_shiny) shiny,bool_or(u.is_first_owner and c.rarete_base='LR') first_owner,
        min(date_trunc('milliseconds',u.date_obtention)) filter(where not special or u.is_shiny or u.is_evolved) oldest,
        max(date_trunc('milliseconds',u.date_obtention)) filter(where not special or u.is_shiny or u.is_evolved) newest
      from public.user_cards u join public.cards c on c.id=u.card_id
      where u.user_id=p_friend_id group by u.card_id,c.id,variant
    ), matching as materialized (
      select i.*,case rarity when 'LR' then 0 when 'SSR' then 1 when 'SR' then 2 when 'R' then 3 else 4 end rarity_rank
      from inventory i left join (select card_id,array_agg(word) words from search_links group by card_id) hits using(card_id)
      where (not duplicates or copies>1) and (not special or specials>0)
        and (cardinality(cats)=0 or category=any(cats)) and (cardinality(rarities)=0 or rarity=any(rarities))
        and (cardinality(terms)=0 or not exists (
          select 1 from unnest(terms) t where position(t in lower(i.nom))=0
            and position(t in lower(coalesce(i.franchise,'')))=0
            and not exists(select 1 from public.card_franchises f where f.card_id=i.card_id and position(t in lower(f.franchise))>0)
            and not coalesce(t=any(hits.words),false)
        ))
    ), page as materialized (
      select * from matching order by
        case when ordering='recent' then newest end desc,
        case when ordering='oldest' then oldest end,
        case when ordering='name' then nom collate public.yk_card_name end,
        rarity_rank,shiny desc,nom collate public.yk_card_name,tie
      offset p_offset limit p_limit
    )
    select jsonb_build_object('total',(select count(*) from matching),'offset',coalesce(p_offset,0),'next',null,
      'counts',jsonb_build_object('locked',0,'frozen',0,'folders','{}'::jsonb,'unfiled',0,'copies',(select coalesce(sum(copies),0) from inventory),
        'groups',(select count(*) from inventory),
        'categories',coalesce((select jsonb_object_agg(category,n) from (select category,count(*) n from inventory group by category) a),'{}'),
        'rarities',coalesce((select jsonb_object_agg(rarity,n) from (select rarity,count(*) n from inventory group by rarity) b),'{}')),
      'groups',coalesce((select jsonb_agg(jsonb_build_object('key',p.card_id::text||':'||p.rarity||':'||p.variant,
        'firstOwner',p.first_owner,'copyCount',case when special then p.specials else p.copies end,
        -- An LR #1 can be hidden behind another copy. Return only its source,
        -- in the same order as the grid, without transferring every instance id.
        'firstLrCopy',case when p.rarity='LR' then (
          select b.source from public.first_lr_copies b
          join public.user_cards u on u.id in (b.card_instance_id,b.evolved_instance_id)
          where b.card_id=p.card_id and u.card_id=p.card_id and u.user_id=p_friend_id
            and public.friend_collection_variant(p.rarity,u.is_shiny,u.is_evolved)=p.variant
            and (not special or u.is_shiny or u.is_evolved)
          order by date_trunc('milliseconds',u.date_obtention) desc,u.id,(b.source='mint') desc limit 1
        ) end,
        'copies',jsonb_build_array((
          select public.friend_collection_copy(u,c) from public.user_cards u join public.cards c on c.id=u.card_id
          where u.user_id=p_friend_id and u.card_id=p.card_id
            and public.friend_collection_variant(p.rarity,u.is_shiny,u.is_evolved)=p.variant
            and (not special or u.is_shiny or u.is_evolved)
          -- A local preference can only reorder otherwise visible copies.
          order by (u.id::text = (p_filters->'preferred'->>(p.card_id::text||':'||p.rarity||':'||p.variant))) desc nulls last,
            (nullif(u.custom_image_url,'') is not null) desc,date_trunc('milliseconds',u.date_obtention) desc,u.id limit 1
        )))) from page p),'[]'))
  );
end; $$;

create function public.get_friend_collection_copies(p_friend_id uuid,p_card_ids uuid[],p_key text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  if public.can_view_collection(viewer,p_friend_id) is not true or public.users_blocked(viewer,p_friend_id) then raise exception 'PROFILE_PRIVATE'; end if;
  if cardinality(p_card_ids)>100 then raise exception 'COLLECTION_PAGE_INVALID'; end if;
  return coalesce((select jsonb_agg(public.friend_collection_copy(u,c)
      order by date_trunc('milliseconds',u.date_obtention) desc,u.id)
    from public.user_cards u join public.cards c on c.id=u.card_id
    where u.user_id=p_friend_id and u.card_id=any(p_card_ids)
      and (p_key is null or p_key=u.card_id::text||':'||c.rarete_base::text||':'||
        public.friend_collection_variant(c.rarete_base::text,u.is_shiny,u.is_evolved))),'[]');
end; $$;

revoke all on function public.get_friend_collection_page(uuid,jsonb,integer,integer),
  public.get_friend_collection_copies(uuid,uuid[],text) from public,anon,authenticated,service_role;
grant execute on function public.get_friend_collection_page(uuid,jsonb,integer,integer),
  public.get_friend_collection_copies(uuid,uuid[],text) to authenticated;
commit;

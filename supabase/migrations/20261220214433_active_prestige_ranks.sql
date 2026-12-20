begin;
set local lock_timeout='3s';

-- Use the same population for the denominator and the active ranks.
create function public.active_prestige_players()
returns table(user_id uuid) language sql stable set search_path='' as $$
  select p.user_id from public.user_profiles p join auth.users u on u.id=p.user_id
  where coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
    and (to_jsonb(u)->>'deleted_at') is null
    and not exists(select 1 from public.account_deletion_log d where d.user_id=p.user_id)
$$;
revoke all on function public.active_prestige_players() from public,anon,authenticated,service_role;

-- Number active finishers in immutable finish order. Private and blocked
-- profiles keep their global place and are hidden only for the viewer.
create function public.active_prestige_ranks(p_key text)
returns table(user_id uuid,prestige_at timestamptz,elite_at timestamptz,mastered_at timestamptz,
  prestige_rank bigint,elite_rank bigint,world_rank bigint,
  first_count bigint,elite_count bigint,master_count bigint)
language sql stable strict set search_path='' as $$
  select b.user_id,b.prestige_at,b.elite_at,b.mastered_at,
    case when b.prestige_rank is not null then row_number() over(order by b.prestige_rank nulls last) end,
    case when b.elite_rank is not null then row_number() over(order by b.elite_rank nulls last) end,
    case when b.world_rank is not null then row_number() over(order by b.world_rank nulls last) end,
    count(b.prestige_rank) over(),count(b.elite_rank) over(),count(b.world_rank) over()
  from public.binder_prestige b
  join public.active_prestige_players() a on a.user_id=b.user_id
  where b.binder_key=p_key and public.prestige_binder_complete(b.user_id,b.binder_key)
$$;
revoke all on function public.active_prestige_ranks(text) from public,anon,authenticated,service_role;

-- Store the picks even while the records are absent.
create or replace function public.binder_prestige_state(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  select public.binder_prestige_progress(p_player,p_key) || coalesce((
    select jsonb_build_object(
      -- The first pick can be outside the current page or search.
      'firstCard',(select jsonb_build_object(
        'id',fc.id,'name',fc.nom,'category',fc.categorie,'rarity',fc.rarete_base,
        'image',coalesce(u.art,fc.image_url),
        'owned',u.id is not null,'shiny',coalesce(u.is_shiny,false),
        'isEvolved',coalesce(u.is_evolved,false)
      ) from public.cards fc
        -- Keep the artwork and both flags on one actual copy.
        left join lateral (
          select c.id,c.is_shiny,c.is_evolved,nullif(btrim(c.custom_image_url),'') art
          from public.user_cards c where c.card_id=fc.id and c.user_id=p_player
          order by (nullif(btrim(c.custom_image_url),'') is not null) desc,
            c.is_evolved desc,c.is_shiny desc,c.date_obtention desc,c.id desc limit 1
        ) u on true
        where fc.id=b.first_card),
      'players',(select count(*) from public.active_prestige_players()),
      'records',jsonb_strip_nulls(jsonb_build_object(
        '1',case when stats.prestige_rank is not null then jsonb_build_object(
          'rank',stats.prestige_rank,'at',b.prestige_at,'reached',stats.first_count) end,
        '2',case when stats.elite_rank is not null then jsonb_build_object(
          'rank',stats.elite_rank,'at',b.elite_at,'reached',stats.elite_count) end
      ))
    ) || case when stats.world_rank is not null then jsonb_build_object(
      'worldRank',stats.world_rank,'masteredAt',b.mastered_at,'masters',stats.master_count) else '{}'::jsonb end
    || case when b.stage=3 then jsonb_build_object(
      'masterCard',case when b.master_card is not null then jsonb_build_object(
        'cardId',b.master_card,'frame','solstice',
        'name',c.nom,'image',c.image_url,'rarity',c.rarete_base,'category',c.categorie,
        'isEvolved',coalesce(diamond.is_evolved,false),
        'shiny',coalesce(diamond.is_shiny,false),
        'owned',diamond.id is not null
      ) end) else '{}'::jsonb end
    from public.binder_prestige b
    left join public.cards c on c.id=b.master_card
    left join lateral (
      select u.id,u.is_evolved,u.is_shiny from public.user_cards u
      where u.user_id=p_player and u.card_id=b.master_card
        and public.diamond_eligible(u.rarity,u.is_shiny)
      order by u.is_evolved desc,u.is_shiny desc,u.id limit 1
    ) diamond on true
    left join public.active_prestige_ranks(p_key) stats on stats.user_id=b.user_id
    where b.user_id=p_player and b.binder_key=p_key
  ),'{}'::jsonb)
$$;
revoke all on function public.binder_prestige_state(uuid,text) from public,anon,authenticated,service_role;

create or replace function public.get_binder_stage_leaderboard(p_binder_key text,p_stage integer,p_offset integer,p_limit integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=auth.uid();
  chosen text:=public.canonical_binder_key(p_binder_key);
  page_size integer:=greatest(1,least(coalesce(p_limit,10),50));
  page_start integer:=greatest(0,coalesce(p_offset,0));
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if not exists(select 1 from public.user_profiles where user_id=viewer)
    or exists(select 1 from public.account_deletion_log where user_id=viewer)
    then raise exception 'PROFILE_MISSING'; end if;
  if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$'
    or p_stage is null or p_stage not between 1 and 3 then raise exception 'INVALID_PRESTIGE'; end if;

  return (
    with finishes as (
      select b.user_id,
        case p_stage when 1 then b.prestige_rank when 2 then b.elite_rank else b.world_rank end as place,
        case p_stage when 1 then b.prestige_at when 2 then b.elite_at else b.mastered_at end as earned
      from public.active_prestige_ranks(chosen) b
    ), visible as materialized (
      select f.place,f.earned,p.user_id,p.pseudo,p.avatar_url,p.user_id=viewer as mine,
        row_number() over(order by f.place)-1 as idx
      from finishes f
      join public.user_profiles p on p.user_id=f.user_id
      where f.place is not null and (p.is_public or p.user_id=viewer)
        and not exists(select 1 from public.user_blocks b where b.blocker_id=viewer and b.blocked_id=p.user_id)
        and not exists(select 1 from public.user_blocks b where b.blocked_id=viewer and b.blocker_id=p.user_id)
    )
    select jsonb_build_object(
      'total',count(*),'myRank',max(place) filter(where mine),'myIndex',max(idx) filter(where mine),
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'playerId',user_id,'rank',place,'at',earned,'name',pseudo,'avatar',avatar_url,'mine',mine,
        'profileStyle',public.billing_profile_cosmetics(user_id)
      ) order by place) filter(where idx>=page_start and idx<page_start::bigint+page_size),'[]'::jsonb)
    ) from visible
  );
end $$;
revoke all on function public.get_binder_stage_leaderboard(text,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_binder_stage_leaderboard(text,integer,integer,integer) to authenticated;

-- The two album RPCs each have a cached path and a live catalogue fallback.
do $patch$
declare fn regprocedure; source text;
  marker text:='bp.user_id=owner_id and bp.binder_key=page.binder_key';
begin
  foreach fn in array array[
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer)'::regprocedure,
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer,boolean)'::regprocedure
  ] loop
    source:=pg_get_functiondef(fn);
    if array_length(string_to_array(source,marker),1)<>3 then raise exception 'PRESTIGE_ACTIVE_ALBUM_PATCH'; end if;
    execute replace(source,marker,marker||' and public.prestige_binder_complete(owner_id,bp.binder_key)');
  end loop;
end $patch$;
commit;

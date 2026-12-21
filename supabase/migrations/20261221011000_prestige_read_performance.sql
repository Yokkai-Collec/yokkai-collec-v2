begin;
set local lock_timeout='3s';

-- Filter the indexed inventory before projecting JSON or checking live auctions.
create or replace function public.get_collection_owned_copies(p_card_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if coalesce(cardinality(p_card_ids),0)>100 then raise exception 'COLLECTION_PAGE_INVALID' using errcode='P0001'; end if;
  return coalesce((select jsonb_agg(public.collection_page_copy(u,c)
      order by u.card_id::text,date_trunc('milliseconds',u.date_obtention) desc,u.id)
    from public.user_cards u join public.cards c on c.id=u.card_id
    where u.user_id=player and u.card_id=any(p_card_ids)),'[]'::jsonb);
end; $$;

-- The catalogue cache contains links, never ownership or completion. Check
-- the version in the same statement snapshot and fall back to live links.
create or replace function public.prestige_binder_complete(player uuid,k text)
returns boolean language plpgsql stable strict set search_path='' as $$
begin
  if (select version=built_version from public.catalogue_links_cache_state where singleton) then
    return exists(select from public.catalogue_binder_links_cache where binder_key=k and counts_for_completion)
      and not exists(select from public.catalogue_binder_links_cache l
        where l.binder_key=k and l.counts_for_completion and not exists(
          select from public.user_cards u where u.user_id=player and u.card_id=l.card_id));
  end if;
  return exists(select from public.catalogue_binder_links where binder_key=k and counts_for_completion)
    and not exists(select from public.catalogue_binder_links l
      where l.binder_key=k and l.counts_for_completion and not exists(
        select from public.user_cards u where u.user_id=player and u.card_id=l.card_id));
end; $$;

create or replace function public.prestige_frame_sources(p_player uuid,p_card uuid)
returns table(binder_key text,master boolean) language plpgsql stable strict set search_path='' as $$
begin
  if not exists(select from public.binder_prestige b where b.user_id=p_player) then return; end if;
  if (select version=built_version from public.catalogue_links_cache_state where singleton) then
    return query
    select b.binder_key,b.stage=3 and b.master_card=p_card and exists(
      select from public.user_cards u where u.card_id=p_card and u.user_id=p_player
        and public.diamond_eligible(u.rarity,u.is_shiny))
    from public.binder_prestige b
    join public.catalogue_binder_links_cache l on l.binder_key=b.binder_key and l.card_id=p_card
    join public.cards c on c.id=p_card
    where b.user_id=p_player
      and (p_card=b.first_card or p_card=b.second_card or b.stage=3
        or (b.stage=2 and c.rarete_base='LR'))
      and exists(select from public.user_cards u where u.card_id=p_card and u.user_id=p_player);
    return;
  end if;
  return query
  select b.binder_key,b.stage=3 and b.master_card=p_card and exists(
    select from public.user_cards u where u.card_id=p_card and u.user_id=p_player
      and public.diamond_eligible(u.rarity,u.is_shiny))
  from public.binder_prestige b
  join public.catalogue_binder_links l on l.binder_key=b.binder_key and l.card_id=p_card
  join public.cards c on c.id=p_card
  where b.user_id=p_player
    and (p_card=b.first_card or p_card=b.second_card or b.stage=3
      or (b.stage=2 and c.rarete_base='LR'))
    and exists(select from public.user_cards u where u.card_id=p_card and u.user_id=p_player);
end; $$;

-- Share completion checks across all visible tiles, even with multiple links.
create function public.prestige_page_ids(player uuid,ids uuid[])
returns uuid[] language sql stable strict set search_path='' as $$
  with candidates as materialized (
    select card,f.binder_key from unnest(ids) card
      cross join lateral public.prestige_frame_sources(player,card) f
  ), binders as materialized (
    select distinct binder_key from candidates
  ), active as materialized (
    select binder_key from binders where public.prestige_binder_complete(player,binder_key)
  )
  select array(select distinct card from candidates join active using(binder_key))
$$;
revoke all on function public.prestige_page_ids(uuid,uuid[]) from public,anon,authenticated,service_role;

-- Leave visibility, pagination and the catalogue fallback of both RPCs intact.
do $upgrade$
declare fn regprocedure; def text; marker text; replacement text;
begin
  for fn,marker,replacement in values
    ('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)'::regprocedure,
     'public.card_has_prestige(owner_id,id)',
     'id=any((select public.prestige_page_ids(owner_id,array(select pg.id from page pg where pg.owned)))::uuid[])'),
    ('public.get_friend_panini_album_cards_page(uuid,text,text,text,boolean,integer,integer,text)'::regprocedure,
     'public.card_has_prestige(p_friend_id,selected.id)',
     'selected.id=any((select public.prestige_page_ids(p_friend_id,array(select pg.id from selected pg where pg.owned)))::uuid[])')
  loop
    def:=pg_get_functiondef(fn);
    if strpos(def,marker)=0 then raise exception 'Missing Prestige projection in %',fn; end if;
    execute replace(def,marker,replacement);
  end loop;
end $upgrade$;

-- Visible ranks only need counts. Avoid a second full score/breakdown
-- aggregation for players whose inventory changed since the latest fold.
do $upgrade$
declare fn regprocedure:='public.get_collection_leaderboard(integer,integer,text,boolean)'::regprocedure;
  def text:=pg_get_functiondef(fn);
  marker text:=$old$select user_id,card_counts from public.collection_score_with_counts(
        array(select user_id from targets except select user_id from cached))$old$;
begin
  if strpos(def,marker)=0 then raise exception 'Unexpected live ranking counts'; end if;
  execute replace(def,marker,$new$
      select u.user_id,jsonb_build_object(
        'sr',count(*) filter(where c.rarete_base='SR'),
        'ssr',count(*) filter(where c.rarete_base='SSR'),
        'lr',count(*) filter(where c.rarete_base='LR'),
        'infinity',count(*) filter(where v.variant in ('infinity','shiny_infinity')),
        'shiny',count(*) filter(where v.variant in ('shiny','shiny_infinity'))) card_counts
      from (select user_id from targets except select user_id from cached) missing
      join public.user_cards u using(user_id)
      join public.cards c on c.id=u.card_id
      cross join lateral (select public.collection_score_variant(c.rarete_base::text,u.is_shiny,u.is_evolved) variant) v
      group by u.user_id$new$);
end $upgrade$;
commit;

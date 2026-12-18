begin;
set local lock_timeout='3s';

-- Cosmetic only. Always check the current owner's inventory. A card can
-- qualify through any of its binders, including an optional slot at Master.
create function public.card_has_prestige(p_player uuid,p_card uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.binder_prestige b
    where b.user_id=p_player
      and (p_card=b.first_card or p_card=b.second_card or (b.stage=3 and exists(
        select 1 from public.catalogue_binder_links l
        where l.binder_key=b.binder_key and l.card_id=p_card)))
  ) and exists(select 1 from public.user_cards u where u.card_id=p_card and u.user_id=p_player)
$$;
revoke all on function public.card_has_prestige(uuid,uuid) from public,anon,authenticated,service_role;

-- Resolve only the cards being rendered. A catalogue id is always evaluated
-- for the caller. A copy id is evaluated for the actual holder, never the viewer.
create function public.get_visible_card_prestige(p_instances uuid[],p_catalogue uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if p_instances is null or p_catalogue is null or cardinality(p_instances)+cardinality(p_catalogue)>500
    then raise exception 'INVALID_PRESTIGE_BATCH'; end if;

  return (
    with copies as materialized (
      select u.id,u.user_id,u.card_id from public.user_cards u where u.id=any(p_instances)
    ), owners as materialized (
      select user_id from (select distinct user_id from copies) people
      where user_id=viewer or public.can_view_collection(viewer,user_id)
    ), requested as materialized (
      select 'i:'||c.id as token,c.user_id,c.card_id from copies c join owners using(user_id)
      union all select 'c:'||id,viewer,id from unnest(p_catalogue) id
    )
    select coalesce(jsonb_agg(r.token),'[]'::jsonb)
    from requested r
    where exists(select 1 from public.binder_prestige b where b.user_id=r.user_id)
      and public.card_has_prestige(r.user_id,r.card_id)
  );
end $$;
revoke all on function public.get_visible_card_prestige(uuid[],uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_visible_card_prestige(uuid[],uuid[]) to authenticated;

-- Public and social projections that omit the copy id keep their existing
-- visibility checks. Resolve the frame there without exposing any owner ids.
do $patch$
declare patch record; source text;
begin
  for patch in select * from (values
    ('public.profile_card_json(public.cards,public.user_cards)',
      $old$'instanceId', uc.id$old$,
      $new$public.card_has_prestige(uc.user_id,c.id)$new$),
    ('public.get_profile_details(text)',
      $old$'image', c.image_url) else a.card_snapshot end) entry$old$,
      $new$uc.user_id=target and public.card_has_prestige(target,c.id)$new$),
    ('public.get_recent_big_pulls(integer)',
      $old$'shiny',pulled.is_shiny$old$,
      $new$(pulled.is_public or pulled.user_id=viewer) and public.card_has_prestige(pulled.user_id,pulled.card_id)$new$),
    ('public.get_friend_panini_album_cards_page(uuid,text,text,text,boolean,integer,integer,text)',
      $old$'owned', selected.owned$old$,
      $new$selected.owned and public.card_has_prestige(p_friend_id,selected.id)$new$),
    ('public.get_license_folder_cards(uuid,text,boolean,integer,integer)',
      $old$'owned', c.owned$old$,
      $new$c.owned and public.card_has_prestige(folder.user_id,c.id)$new$),
    ('public.get_shared_card(text)',
      $old$'isEvolved', share.is_evolved$old$,
      $new$public.card_has_prestige(share.owner_id,share.card_id)$new$),
    ('public.list_card_shares(integer)',
      $old$'isEvolved', share.is_evolved$old$,
      $new$public.card_has_prestige(share.owner_id,share.card_id)$new$),
    ('public.browse_auctions_page(integer,text,text,text,text,text)',
      $old$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb)$old$,
      $new$public.card_has_prestige((case when a.status='sold' then a.buyer_id else a.seller_id end),a.card_id)$new$),
    ('public.get_auction(uuid)',
      $old$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb)$old$,
      $new$public.card_has_prestige((case when a.status='sold' then a.buyer_id else a.seller_id end),c.id)$new$),
    ('public.list_auctions()',
      $old$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb)$old$,
      $new$public.card_has_prestige((case when a.status='sold' then a.buyer_id else a.seller_id end),c.id)$new$),
    ('public.list_auctions_page(jsonb,integer)',
      $old$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb)$old$,
      $new$public.card_has_prestige((case when a.status='sold' then a.buyer_id else a.seller_id end),a.card_id)$new$),
    ('public.get_profile_active_auctions(uuid,jsonb,integer)',
      $old$'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb)$old$,
      $new$public.card_has_prestige((case when a.status='sold' then a.buyer_id else a.seller_id end),a.card_id)$new$)
  ) as patches(signature,marker,expression) loop
    source:=pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(source,patch.marker),1)<>2 then
      raise exception 'PRESTIGE_DISPLAY_PATCH %',patch.signature;
    end if;
    execute replace(source,patch.marker,'''prestige'','||patch.expression||','||patch.marker);
  end loop;
  source:=pg_get_functiondef('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)'::regprocedure);
  if strpos(source,'public.binder_card_presentation(owner_id,id)')=0 then
    raise exception 'PRESTIGE_DISPLAY_PATCH binder';
  end if;
  execute replace(source,'public.binder_card_presentation(owner_id,id)',
    $new$public.binder_card_presentation(owner_id,id) ||
      case when owned and public.card_has_prestige(owner_id,id)
        then '{"prestige":true}'::jsonb else '{}'::jsonb end$new$);
end $patch$;
notify pgrst,'reload schema';
commit;

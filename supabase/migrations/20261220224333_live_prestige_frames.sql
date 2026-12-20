begin;
set local lock_timeout='3s';

-- SSR Infinity can carry the legacy shiny flag. Only LR Shiny copies are
-- excluded from Diamond, independently of evolution and Master progression.
create function public.diamond_eligible(p_rarity public.card_rarity,p_shiny boolean)
returns boolean language sql immutable strict set search_path='' as $$
  select p_rarity <> 'LR' or not p_shiny
$$;
revoke all on function public.diamond_eligible(public.card_rarity,boolean) from public,anon,authenticated,service_role;

-- The binder picker has one tile per catalogue card. Prefer an eligible LR
-- when both variants exist, and keep the artwork and effects of the same copy.
create or replace function public.binder_card_presentation(p_owner uuid,p_card uuid)
returns jsonb language sql stable set search_path='' as $$
  select coalesce((
    select case when equipped then public.profile_card_json(c, uc)
      when uc.is_shiny or uc.is_evolved then jsonb_build_object('shiny',uc.is_shiny,'isEvolved',uc.is_evolved)
      else '{}'::jsonb end
    from public.user_cards uc join public.cards c on c.id=uc.card_id
    cross join lateral (select exists(select 1 from public.card_cosmetic_equipment e
      where e.card_id=uc.id and e.user_id=uc.user_id) as equipped) effects
    where uc.user_id=p_owner and uc.card_id=p_card and (uc.rarity='LR' or equipped)
    order by public.diamond_eligible(uc.rarity,uc.is_shiny) desc,
      equipped desc,case when uc.rarity='LR' then uc.is_evolved end desc,
      uc.date_obtention desc,uc.id desc
    limit 1
  ),'{}'::jsonb)
$$;

-- A card may appear in multiple binders. Resolve each entitlement separately
-- so a normal frame from one cannot reactivate a suspended Master from another.
create function public.prestige_frame_sources(p_player uuid,p_card uuid)
returns table(binder_key text,master boolean)
language sql stable strict set search_path='' as $$
  select b.binder_key,b.stage=3 and b.master_card=p_card and exists(
    select 1 from public.user_cards u where u.card_id=p_card and u.user_id=p_player
      and public.diamond_eligible(u.rarity,u.is_shiny))
  from public.binder_prestige b
  join public.catalogue_binder_links l on l.binder_key=b.binder_key and l.card_id=p_card
  join public.cards c on c.id=p_card
  where b.user_id=p_player
    and (p_card=b.first_card or p_card=b.second_card or b.stage=3
      or (b.stage=2 and c.rarete_base='LR'))
    and exists(select 1 from public.user_cards u where u.card_id=p_card and u.user_id=p_player)
$$;
revoke all on function public.prestige_frame_sources(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function public.card_has_prestige(p_player uuid,p_card uuid)
returns boolean language sql stable set search_path='' as $$
  select exists(
    select 1 from public.prestige_frame_sources(p_player,p_card) f
    where public.prestige_binder_complete(p_player,f.binder_key)
  )
$$;

create or replace function public.set_master_card(p_binder_key text,p_card_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare player uuid:=auth.uid(); chosen text:=public.canonical_binder_key(p_binder_key);
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform 1 from public.binder_prestige where user_id=player and binder_key=chosen
    and stage=3 and master_card is null and public.prestige_binder_complete(player,chosen) for update;
  if not found then raise exception 'MASTER_CARD_UNAVAILABLE'; end if;
  perform 1 from public.user_cards u where u.user_id=player and u.card_id=p_card_id
    and public.diamond_eligible(u.rarity,u.is_shiny)
    and exists(select 1 from public.catalogue_binder_links l where l.binder_key=chosen and l.card_id=u.card_id)
    limit 1 for update;
  if not found then raise exception 'INVALID_MASTER_CARD'; end if;
  update public.binder_prestige set master_card=p_card_id
    where user_id=player and binder_key=chosen;
  return public.binder_prestige_state(player,chosen);
end $$;
revoke all on function public.set_master_card(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_master_card(text,uuid) to authenticated;
-- Keep the original prestige tokens for older clients. Add frame metadata only for visible cards.
create or replace function public.get_visible_card_prestige(p_instances uuid[],p_catalogue uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if p_instances is null or p_catalogue is null or cardinality(p_instances)+cardinality(p_catalogue)>500
    then raise exception 'INVALID_PRESTIGE_BATCH'; end if;

  return (
    with copies as materialized (
      select u.id,u.user_id,u.card_id,public.diamond_eligible(u.rarity,u.is_shiny) eligible
      from public.user_cards u where u.id=any(p_instances)
    ), owners as materialized (
      select user_id from (select distinct user_id from copies) people
      where user_id=viewer or public.can_view_collection(viewer,user_id)
    ), requested as materialized (
      select 'i:'||c.id as token,c.user_id,c.card_id,c.eligible from copies c join owners using(user_id)
      union all select 'c:'||id,viewer,id,true from unnest(p_catalogue) id
    ), candidates as materialized (
      select r.token,r.user_id,f.binder_key,f.master and r.eligible as master
      from requested r cross join lateral public.prestige_frame_sources(r.user_id,r.card_id) f
    ), pairs as materialized (
      select distinct user_id,binder_key from candidates
    ), active as materialized (
      -- Check completeness once per owner and binder, not once per copy.
      select p.*,b.stage from pairs p
      join public.binder_prestige b using(user_id,binder_key)
      where public.prestige_binder_complete(p.user_id,p.binder_key)
    ), visible as (
      select token,bool_or(master) master,max(stage) stage
      from candidates join active using(user_id,binder_key)
      group by token
    )
    select coalesce(jsonb_agg(token),'[]'::jsonb) ||
      coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
        'token',token,'stage',stage,'frame',case when master then 'solstice' end
      )) order by token) filter (where stage>=2),'[]'::jsonb)
    from visible
  );
end $$;

-- Re-evaluate the owner's cosmetic at read time. Never expose the owner ID
-- or attach this entitlement to the copy received by a different account.
do $shares$
declare fn regprocedure; src text;
  marker text:='''prestige'',public.card_has_prestige(share.owner_id,share.card_id)';
begin
  foreach fn in array array['public.get_shared_card(text)'::regprocedure,
                            'public.list_card_shares(integer)'::regprocedure] loop
    src:=pg_get_functiondef(fn);
    if array_length(string_to_array(src,marker),1)<>2 then raise exception 'MASTER_SHARE_DRIFT %',fn; end if;
    execute replace(src,marker,marker||$extra$,
      'master',public.diamond_eligible(share.rarity,share.shiny) and exists(
        select 1 from public.prestige_frame_sources(share.owner_id,share.card_id) f
        where f.master and public.prestige_binder_complete(share.owner_id,f.binder_key)
      )$extra$);
  end loop;
end $shares$;
commit;

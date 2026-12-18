begin;
set local lock_timeout='3s';

-- SSR fusions (including legacy shiny-only copies) use the shiny bit for
-- Infinity. LR uses it for a separate collectible. Convert only those fusions.
-- Ordinary copies keep their acquisition rarity. Existing LR variants survive
-- a temporary catalogue downgrade. Run before cards_capture_first_lr_copy.
create function public.promote_ssr_infinity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.user_cards set rarity='LR',is_shiny=false,is_evolved=true
  where card_id=new.id and rarity='SSR' and (is_evolved or is_shiny);
  return new;
end; $$;
revoke all on function public.promote_ssr_infinity() from public,anon,authenticated,service_role;
create trigger cards_adapt_ssr_infinity after update of rarete_base on public.cards
  for each row when (new.rarete_base='LR' and old.rarete_base is distinct from new.rarete_base)
  execute function public.promote_ssr_infinity();

-- Serialize a concurrent fusion with the catalogue write. If promotion won,
-- abort the stale fusion (including its deletes) so the caller can refresh.
create function public.guard_ssr_fusion_rarity() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (select rarete_base from public.cards where id=new.card_id for share)='LR' then
    raise exception 'SSR_CARD_NOT_OWNED' using errcode='P0001';
  end if;
  return new;
end; $$;
revoke all on function public.guard_ssr_fusion_rarity() from public,anon,authenticated,service_role;
create trigger user_cards_guard_ssr_fusion before insert on public.user_cards
  for each row when (new.rarity='SSR' and new.is_shiny)
  execute function public.guard_ssr_fusion_rarity();

-- Keep the existing privacy, paging, auction and pricing behavior. SSR
-- Infinity belongs in the normal owner list, even for old shiny-only rows.
create or replace function public.get_card_discovery(
  p_card_id uuid,
  p_owner_offset integer default 0,
  p_owner_limit integer default 12,
  p_is_shiny boolean default false
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player_id uuid:=auth.uid();
  result jsonb;
  ssr boolean;
  safe_limit integer:=least(greatest(coalesce(p_owner_limit,12),1),30);
  safe_offset integer:=greatest(coalesce(p_owner_offset,0),0);
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  select rarete_base='SSR' into ssr from public.cards where id=p_card_id;
  if ssr then
    p_is_shiny:=false;
  end if;
  with holders as materialized (
    select uc.user_id, count(*) copies,
      bool_or(f.card_instance_id is not null) first_copy,
      public.can_view_collection(player_id,uc.user_id) visible
    from public.user_cards uc
    left join public.first_lr_copies f on f.card_id=uc.card_id
      and uc.id=coalesce(f.evolved_instance_id,f.card_instance_id)
    where uc.card_id=p_card_id and (ssr or uc.is_shiny is not distinct from p_is_shiny)
    group by uc.user_id
  ), ordered as (
    select h.*,case when visible then p.pseudo end display_name,
      visible and public.friendship_state(player_id,h.user_id)='accepted' is_friend
    from holders h join public.user_profiles p on p.user_id=h.user_id
    order by first_copy desc,is_friend desc,display_name,h.user_id
    offset safe_offset limit safe_limit
  )
  select jsonb_build_object(
    'card',jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'liveFranchise',true,
      'anime',c.franchise,'rarity',c.rarete_base,'image',c.image_url,'shiny',p_is_shiny),
    'marketValue',(select avg(a.current_price)::numeric(12,2)
      from public.auctions a join public.user_cards sold_uc on sold_uc.id=a.card_instance_id
      where a.status='sold' and sold_uc.card_id=c.id
        and sold_uc.is_shiny is not distinct from p_is_shiny),
    'activeAuctionId',(select a.id
      from public.auctions a join public.user_cards auc_uc on auc_uc.id=a.card_instance_id
      where not a.is_black_market and a.status='active' and auc_uc.card_id=c.id
        and auc_uc.is_shiny is not distinct from p_is_shiny order by a.ends_at limit 1),
    'wishlisted',exists(select 1 from public.wishlists w where w.user_id=player_id and w.card_id=c.id),
    'ownerCount',(select count(*) from holders),
    'owners',coalesce((select jsonb_agg(
      case when visible then jsonb_build_object(
        'id',user_id,'pseudo',display_name,'copies',copies,'isFriend',is_friend
      ) else jsonb_build_object('private',true) end
      || jsonb_build_object('firstLrCopy',first_copy)
      order by first_copy desc,is_friend desc,display_name,user_id)
      from ordered),'[]'::jsonb)
  ) into result from public.cards c where c.id=p_card_id;
  if result is null then raise exception 'CARD_NOT_FOUND' using errcode='P0001'; end if;
  return result;
end; $$;

commit;

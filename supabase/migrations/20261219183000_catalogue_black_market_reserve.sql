begin;
set local lock_timeout='3s';

-- Sold stock keeps a historical row with card_id cleared.
create index black_market_stock_held_card_idx
  on public.black_market_stock(card_id, is_shiny) where card_id is not null;

create or replace function public.get_card_discovery(
  p_card_id uuid,
  p_owner_offset integer default 0,
  p_owner_limit integer default 12,
  p_is_shiny boolean default false
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player_id uuid:=auth.uid();
  result jsonb;
  catalogue_rarity public.card_rarity;
  safe_limit integer:=least(greatest(coalesce(p_owner_limit,12),1),30);
  safe_offset integer:=greatest(coalesce(p_owner_offset,0),0);
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  select rarete_base into catalogue_rarity from public.cards where id=p_card_id;
  if catalogue_rarity='SSR' then
    p_is_shiny:=false;
  end if;
  with holders as materialized (
    select uc.user_id, count(*) copies,
      -- One badge per owner in the selected variant, including legacy SSR fusions.
      bool_or((catalogue_rarity='LR' and uc.is_evolved)
        or (catalogue_rarity='SSR' and (uc.is_evolved or uc.is_shiny))) has_infinity,
      bool_or(f.card_instance_id is not null) first_copy,
      public.can_view_collection(player_id,uc.user_id) visible
    from public.user_cards uc
    left join public.first_lr_copies f on f.card_id=uc.card_id
      and uc.id=coalesce(f.evolved_instance_id,f.card_instance_id)
    where uc.card_id=p_card_id and (catalogue_rarity='SSR' or uc.is_shiny is not distinct from p_is_shiny)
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
    -- Show one anonymous reserve entry on every page, outside player pagination.
    -- Do not expose provenance, instance IDs, or unpublished auction details.
    'blackMarketReserve',(
      select jsonb_build_object(
        'copies',count(*),
        'firstLrCopy',bool_or(f.card_instance_id is not null),
        'hasInfinity',bool_or((catalogue_rarity='LR' and s.is_evolved)
          or (catalogue_rarity='SSR' and (s.is_evolved or s.is_shiny)))
      )
      from public.black_market_stock s
      left join public.first_lr_copies f on f.card_id=s.card_id
        and s.card_instance_id=coalesce(f.evolved_instance_id,f.card_instance_id)
      where s.card_id=c.id and (catalogue_rarity='SSR' or s.is_shiny is not distinct from p_is_shiny)
      having count(*)>0
    ),
    'ownerCount',(select count(*) from holders),
    'owners',coalesce((select jsonb_agg(
      case when visible then jsonb_build_object(
        'id',user_id,'pseudo',display_name,'copies',copies,'isFriend',is_friend,
        'hasInfinity',has_infinity
      ) else jsonb_build_object('private',true) end
      || jsonb_build_object('firstLrCopy',first_copy)
      order by first_copy desc,is_friend desc,display_name,user_id)
      from ordered),'[]'::jsonb)
  ) into result from public.cards c where c.id=p_card_id;
  if result is null then raise exception 'CARD_NOT_FOUND' using errcode='P0001'; end if;
  return result;
end; $$;

commit;

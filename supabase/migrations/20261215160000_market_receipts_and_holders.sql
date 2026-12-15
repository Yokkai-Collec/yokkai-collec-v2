begin;

create or replace function public.get_market_request_receipt(p_sale_id uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'card', a.card_snapshot,
    'name', a.card_snapshot->>'name',
    'rarity', a.card_snapshot->>'rarity',
    'amount', a.current_price,
    'seller', seller.pseudo,
    'buyer', buyer.pseudo,
    'soldAt', a.ends_at
  )
  from public.auctions a
  left join public.user_profiles seller on seller.user_id = a.seller_id
  left join public.user_profiles buyer on buyer.user_id = a.buyer_id
  where a.id = p_sale_id
    and a.status = 'sold'
    and a.buy_request_id is not null
    and auth.uid() in (a.buyer_id, a.seller_id);
$$;

revoke all on function public.get_market_request_receipt(uuid) from public, anon;
grant execute on function public.get_market_request_receipt(uuid) to authenticated;
create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then (
      with offers as (
        select r.id,r.card_id,r.rarity,r.is_shiny,r.is_evolved,r.price,count(*) over() as total
        from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
        where i.notice_id=p_notification.id and r.status='open' and r.expires_at>now()
          and not public.users_blocked(p_notification.user_id,r.buyer_id) and public.request_alert_matches(p_notification.user_id,r)
          and exists(select 1 from public.user_cards u where u.user_id=p_notification.user_id
            and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
            and public.market_request_copy_eligible(u))
          and not exists(select 1 from public.market_request_preferences pref where pref.user_id=p_notification.user_id
            and (r.price<pref.minimum_price or (pref.duplicates_only and public.request_inventory_count(pref.user_id,r.card_id,r.rarity,r.is_shiny,r.is_evolved)<2)))
        order by r.price desc,r.id limit 4
      )
      select jsonb_build_object(
        'requestCount',coalesce(max(o.total),0),
        'cardName',(array_agg(c.nom order by o.price desc,o.id))[1],
        'karaAmount',max(o.price),
        'requestCards',coalesce(jsonb_agg(jsonb_build_object(
          'name',c.nom,'image',c.image_url,'rarity',o.rarity,'shiny',o.is_shiny,'isEvolved',o.is_evolved
        ) order by o.price desc,o.id),'[]'::jsonb)
      ) from offers o join public.cards c on c.id=o.card_id
    )
    when p_notification.type='auction_won' then coalesce((
      select jsonb_build_object(
        'purchaseCount',max(p.total),'karaAmount',max(p.amount),
        'requestCards',jsonb_agg(jsonb_build_object(
          'name',c.nom,'image',c.image_url,'rarity',p.rarity,'shiny',p.is_shiny,'isEvolved',p.is_evolved
        ) order by p.closed_at desc,p.id)
      ) from (
        select r.id,r.card_id,r.rarity,r.is_shiny,r.is_evolved,r.closed_at,
          count(*) over() total,sum(r.price) over() amount
        from public.market_requests r
        where r.purchase_notice_id=p_notification.id and r.buyer_id=p_notification.user_id
        order by r.closed_at desc,r.id limit 4
      ) p join public.cards c on c.id=p.card_id
      having count(*)>0
    ),(select jsonb_build_object('purchaseCount',1,'karaAmount',a.current_price,
        'requestCards',case when a.card_snapshot->>'image' is not null then jsonb_build_array(a.card_snapshot) end)
      from public.auctions a where a.id=p_notification.reference_id and a.buy_request_id is not null
        and a.buyer_id=p_notification.user_id and a.status='sold'),'{}'::jsonb)
    when p_notification.type in ('market_request_locked','market_request_unavailable','market_request_obtained') then (
      select jsonb_build_object(
        'cardName',min(c.nom),'karaAmount',sum(r.price),
        'refundCards',jsonb_agg(jsonb_build_object('name',c.nom,'amount',r.price) order by r.closed_at,r.id)
      ) from public.market_requests r join public.cards c on c.id=r.card_id
      where r.refund_notice_id=p_notification.id and r.buyer_id=p_notification.user_id and r.status='cancelled'
    )
    else '{}'::jsonb end
$$;

create or replace function public.get_card_discovery(
  p_card_id uuid,
  p_owner_offset integer default 0,
  p_owner_limit integer default 12,
  p_is_shiny boolean default false
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player_id uuid:=auth.uid();
  result jsonb;
  safe_limit integer:=least(greatest(coalesce(p_owner_limit,12),1),30);
  safe_offset integer:=greatest(coalesce(p_owner_offset,0),0);
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  with holders as materialized (
    select uc.user_id, count(*) copies,
      bool_or(f.card_instance_id is not null) first_copy,
      public.can_view_collection(player_id,uc.user_id) visible
    from public.user_cards uc
    left join public.first_lr_copies f on f.card_id=uc.card_id
      and uc.id=coalesce(f.evolved_instance_id,f.card_instance_id)
    where uc.card_id=p_card_id and uc.is_shiny is not distinct from p_is_shiny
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

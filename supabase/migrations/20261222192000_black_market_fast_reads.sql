-- Lightweight status used by the event hub, Deal and archives.
create or replace function public.black_market_timing_at(stamp timestamptz)
returns jsonb language plpgsql stable set search_path='' as $$
declare
  edition public.black_market_editions%rowtype;
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into edition from public.black_market_editions e
  where e.ends_at > stamp or exists (
    select from public.auctions a where a.black_market_day=e.opening_day
      and a.status='active' and a.ends_at > stamp
  ) order by e.starts_at limit 1;
  return jsonb_build_object(
    'startsAt',edition.starts_at,'endsAt',greatest(edition.ends_at,(
      select max(a.ends_at) from public.auctions a
      where a.black_market_day=edition.opening_day and a.status='active'
    )), 'idleStatus',(select idle_status from public.black_market_config where singleton)
  );
end $$;
revoke all on function public.black_market_timing_at(timestamptz) from public,anon,authenticated,service_role;

create or replace function public.get_black_market_timing()
returns jsonb language sql stable security definer set search_path='' as $$
  select public.black_market_timing_at(statement_timestamp());
$$;
revoke all on function public.get_black_market_timing() from public,anon,authenticated,service_role;
grant execute on function public.get_black_market_timing() to authenticated;

-- One summary per lot. Bidder profiles, balances and history stay on the detail page.
create or replace function public.get_black_market_event()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  stamp timestamptz := statement_timestamp();
  timing jsonb := public.black_market_timing_at(stamp);
  player_id uuid := auth.uid();
  edition public.black_market_editions%rowtype;
  active_auctions jsonb := '[]'::jsonb;
  upcoming_cards jsonb := '[]'::jsonb;
begin
  select * into edition from public.black_market_editions
    where starts_at=(timing->>'startsAt')::timestamptz;
  if edition.starts_at > stamp then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'name', d.nom, 'category', d.categorie,
      'anime', d.franchise, 'image', d.image_url, 'rarity', copy.rarity
    ) || case when a.card_snapshot->>'firstLrCopy' in ('legacy', 'mint')
      then jsonb_build_object('firstLrCopy', a.card_snapshot->'firstLrCopy',
        'shiny', copy.is_shiny, 'isEvolved', copy.is_evolved)
      else '{}'::jsonb end order by d.nom, a.id), '[]'::jsonb)
    into upcoming_cards
    from public.auctions a
    join public.black_market_stock copy on copy.card_instance_id = a.black_market_stock_id
    join public.cards d on d.id = copy.card_id
    where a.black_market_day = edition.opening_day and a.status = 'active';
  elsif edition.opening_day is not null then
    with lots as materialized (
      select a.id,a.card_snapshot,a.current_price,a.buyer_id,a.seller_id,a.ends_at,
        s.card_id,coalesce(d.favoris_count,0) as popularity
      from public.auctions a
      join public.black_market_stock s on s.card_instance_id=a.black_market_stock_id
      join public.cards d on d.id=s.card_id
      where a.black_market_day=edition.opening_day and a.is_black_market
        and a.status='active' and a.ends_at>stamp
    ), offers as (
      select b.auction_id,count(*) as n,bool_or(b.bidder_id=player_id) as mine
      from public.bids b join lots l on l.id=b.auction_id group by b.auction_id
    ), owned as (
      select card_id,count(*) as n from public.user_cards
      where user_id=player_id and card_id in (select card_id from lots) group by card_id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',l.id,'card',l.card_snapshot,'sellerId',l.seller_id,'seller','',
      'amount',l.current_price,'buyerId',l.buyer_id,'endsAt',l.ends_at,'isBlackMarket',true,
      'bids',coalesce(b.n,0),'hasBid',coalesce(b.mine,false),'status','active',
      'popularity',l.popularity,'ownedCount',coalesce(o.n,0),'watched',w.user_id is not null
    ) order by l.id),'[]'::jsonb) into active_auctions
    from lots l left join offers b on b.auction_id=l.id
    left join owned o on o.card_id=l.card_id
    left join public.auction_watchers w on w.auction_id=l.id and w.user_id=player_id;
  end if;
  return timing || jsonb_build_object('auctions',active_auctions,'upcomingCards',upcoming_cards);
end $$;

-- Bulk read path. Keep the existing per-ID checks under lock on the write path.
create or replace function public.black_market_available_cards(p_player uuid, p_rarity text)
returns setof public.user_cards language sql stable set search_path='' as $$
  with traded as materialized (
    select unnest(offered_card_ids || requested_card_ids) as id
    from public.trade_offers where status='pending'
  )
  select u.* from public.user_cards u
  join public.cards c on c.id=u.card_id and c.rarete_base=u.rarity
  where u.user_id=p_player and u.rarity in ('LR','SSR')
    and (p_rarity is null or u.rarity::text=p_rarity) and not u.is_locked
    and not exists(select from traded where id=u.id)
    and not exists(select from public.auctions where card_instance_id=u.id and status='active')
    and not exists(select from public.anticheat_trade_card_holds where card_id=u.id);
$$;
revoke all on function public.black_market_available_cards(uuid,text) from public,anon,authenticated,service_role;

-- Resolve only the saved instance IDs from this player's current inventory.
create or replace function public.restore_black_market_deal(p_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  result jsonb;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if not public.black_market_altar_open(statement_timestamp()) then raise exception 'BLACK_MARKET_NOT_OPEN'; end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 6 then raise exception 'ALTAR_INVALID'; end if;
  with available as materialized (
    select u.* from public.black_market_available_cards(player,null) u
    where u.card_id in (select card_id from public.user_cards where user_id=player and id=any(p_ids))
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'instanceId',a.id,'obtainedAt',a.date_obtention,'shiny',a.is_shiny,'isEvolved',a.is_evolved,
    'firstLrCopy',public.auction_first_lr_copy_source(a.id),'customImageUrl',a.custom_image_url,
    'id',c.id,'name',c.nom,'rarity',a.rarity,'category',c.categorie,'anime',c.franchise,
    'image',coalesce(nullif(a.custom_image_url,''),c.image_url),
    'copies',(select count(*) from public.user_cards where user_id=player and card_id=c.id and rarity=a.rarity),
    'evolvable',(select count(*) from available t where t.card_id=c.id and not t.is_evolved and t.is_shiny=a.is_shiny)
  )),'[]'::jsonb) into result from available a join public.cards c on c.id=a.card_id where a.id=any(p_ids);
  return result;
end $$;
revoke all on function public.restore_black_market_deal(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.restore_black_market_deal(uuid[]) to authenticated;

create or replace function public.list_black_market_sacrifices(
  p_rarity text, p_search text default '', p_offset integer default 0,
  p_category text default '', p_license text default '', p_order text default 'recent',
  p_duplicates boolean default false
)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  result jsonb;
  term text := lower(btrim(left(coalesce(p_search,''),100)));
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if not public.black_market_altar_open(statement_timestamp()) then raise exception 'BLACK_MARKET_NOT_OPEN'; end if;
  if p_rarity is null or p_rarity not in ('LR','SSR') then raise exception 'ALTAR_INVALID'; end if;

  -- Build the available filters before paginating. A protected copy still
  -- belongs to the player, even though it is absent from the selection grid.
  with owned as (
    select card_id, count(*) as copies from public.user_cards
    where user_id=player and rarity::text=p_rarity group by card_id
  ), available as materialized (
    select u.id,u.card_id,u.date_obtention,u.custom_image_url,u.is_shiny,u.is_evolved
    from public.black_market_available_cards(player,p_rarity) u
  ), eligible as materialized (
    select a.card_id,min(a.date_obtention) as oldest,max(a.date_obtention) as recent,
      c.nom,c.categorie,c.franchise,c.image_url as image,o.copies
    from available a join public.cards c on c.id=a.card_id
    join owned o on o.card_id=a.card_id
    group by a.card_id,c.id,o.copies
  ), filtered as materialized (
    select * from eligible e
    where (p_category='' or e.categorie=p_category)
      and (p_license='' or e.franchise=p_license)
      and (not p_duplicates or e.copies>1)
      and (term='' or strpos(lower(e.nom || ' ' || coalesce(e.franchise,'')),term)>0)
  ), visible as (
    select f.*,row_number() over w as position from filtered f
    window w as (order by case when p_order='copies' then copies end desc,
      case when p_order='name' then lower(nom) end,
      case when p_order='oldest' then oldest end,
      recent desc,card_id)
    order by position offset greatest(0,p_offset) limit 12
  )
  select jsonb_build_object(
    'categories',array(select distinct categorie from eligible where categorie<>'' order by categorie),
    'licenses',array(select distinct franchise from eligible where franchise<>''
      and (p_category='' or categorie=p_category) order by franchise),
    'total',(select count(*) from filtered),
    'hasMore',(select count(*) from filtered)>greatest(0,p_offset)::bigint+12,
    'cards',coalesce(jsonb_agg(jsonb_build_object(
      'id',v.card_id,'name',v.nom,'rarity',p_rarity,
      'category',v.categorie,'anime',v.franchise,'image',v.image,'copies',v.copies,
      'instances',(select jsonb_agg(jsonb_build_object(
        'instanceId',a.id,'obtainedAt',a.date_obtention,'shiny',a.is_shiny,
        'isEvolved',a.is_evolved,'firstLrCopy',a.first_copy,'customImageUrl',a.custom_image_url)
        order by (a.first_copy is not null),a.is_evolved,a.is_shiny,a.date_obtention desc,a.id)
        from (select x.*, public.auction_first_lr_copy_source(x.id) as first_copy from available x where x.card_id=v.card_id offset 0) a)
    ) order by v.position),'[]'::jsonb)) into result from visible v;
  return result;
end $$;

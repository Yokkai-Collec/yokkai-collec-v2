create table public.black_market_sacrifices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default clock_timestamp(),
  offerings jsonb not null,
  reward jsonb not null
);
alter table public.black_market_sacrifices enable row level security;
revoke all on public.black_market_sacrifices from public,anon,authenticated,service_role;
create index black_market_sacrifices_player on public.black_market_sacrifices(user_id,created_at desc,id);

create function public.get_my_black_market_sacrifices(p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player uuid := auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  return (select coalesce(jsonb_agg(page order by page."createdAt" desc,page.id),'[]'::jsonb)
    from (select id,created_at as "createdAt",offerings,reward
      from public.black_market_sacrifices where user_id=player
      order by created_at desc,id offset greatest(0,p_offset) limit 11) page);
end $$;

revoke all on function public.get_my_black_market_sacrifices(integer) from public,anon,service_role;
grant execute on function public.get_my_black_market_sacrifices(integer) to authenticated;

-- Same window as get_black_market_event(), including a lot extended past closing.
create function public.black_market_altar_open(p_at timestamptz)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select from public.black_market_editions e
    where e.starts_at <= p_at and (
      e.ends_at > p_at or exists (
        select from public.auctions a where a.black_market_day = e.opening_day
          and a.is_black_market and a.status = 'active' and a.ends_at > p_at
      )
    )
  );
$$;

-- Shared by browsing and the locked write path. Never expose a player's
-- protected cards, pending trades or investigation details through the API.
create function public.black_market_altar_candidates(
  p_player uuid, p_rarity text, p_ids uuid[]
) returns setof public.user_cards language sql stable as $$
  select u.* from public.user_cards u
  join public.cards c on c.id=u.card_id and c.rarete_base=u.rarity
  where u.user_id=p_player and u.rarity in ('LR','SSR')
    and (p_rarity is null or u.rarity::text=p_rarity)
    and (p_ids is null or u.id=any(p_ids))
    and not u.is_locked
    and cardinality(public.black_market_recovery_blocks(u.id))=0;
$$;

revoke all on function public.black_market_altar_open(timestamptz),
  public.black_market_altar_candidates(uuid,text,uuid[]) from public,anon,authenticated,service_role;

create function public.list_black_market_sacrifices(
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
    select u.id,u.card_id,u.date_obtention,u.custom_image_url,u.is_shiny,u.is_evolved,
      public.auction_first_lr_copy_source(u.id) as first_copy
    from public.black_market_altar_candidates(player,p_rarity,null) u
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
        from available a where a.card_id=v.card_id)
    ) order by v.position),'[]'::jsonb)) into result from visible v;
  return result;
end $$;

create function public.sacrifice_black_market_cards(p_ids uuid[],p_keep_one boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  tier public.card_rarity;
  excluded text[];
  reward public.cards%rowtype;
  copy_id uuid;
  shiny boolean;
  removed integer;
  recovered integer;
  reserve_ids uuid[];
  offerings jsonb;
  is_new boolean;
  receipt jsonb;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if cardinality(p_ids) is distinct from 3 or array_ndims(p_ids)<>1 or
     (select count(distinct id) from unnest(p_ids) id)<>3 then
    raise exception 'ALTAR_INVALID';
  end if;
  perform 1 from public.user_profiles where user_id=player for update;
  perform 1 from public.user_cards where user_id=player and id=any(p_ids) order by id for update;

  -- Revalidate after taking the locks. A second submission cannot consume
  -- anything after the first transaction has removed the three instances.
  if not public.black_market_altar_open(clock_timestamp()) then raise exception 'BLACK_MARKET_NOT_OPEN'; end if;
  select u.rarity,array_agg(lower(btrim(split_part(c.nom,' (',1)))) into tier,excluded
    from public.black_market_altar_candidates(player,null,p_ids) u
    join public.cards c on c.id=u.card_id
    group by u.rarity having count(*)=3;
  if not found then raise exception 'ALTAR_INVALID'; end if;

  if p_keep_one and exists (
    select from public.user_cards picked
    where picked.user_id=player and picked.id=any(p_ids)
      and not exists (select from public.user_cards kept where kept.user_id=player
        and kept.card_id=picked.card_id and kept.id<>all(p_ids))
  ) then raise exception 'ALTAR_LAST_COPY'; end if;

  -- Keep variants of the same character out of the draw. Only normal pack
  -- cards are awarded. As in pack openings only LR rolls can turn Shiny.
  select c.* into reward from public.cards c
    where c.rarete_base=tier and not c.event_only
      and lower(btrim(split_part(c.nom,' (',1)))<>all(excluded)
    order by random() limit 1 for share;
  if not found then raise exception 'ALTAR_NO_REWARD'; end if;
  shiny := tier='LR' and random()<.005;
  -- Keep each #1 or Shiny LR once, with its evolution and provenance.
  -- A past sale may have left an empty slot referenced by auction history.
  select jsonb_agg(jsonb_build_object('id',u.card_id,'instanceId',u.id,'name',c.nom,
           'shiny',u.is_shiny,'isEvolved',u.is_evolved,'firstLrCopy',badge.source)
           order by array_position(p_ids,u.id)),
         array_agg(u.id) filter (where u.rarity='LR' and (u.is_shiny or badge.source is not null))
    into offerings,reserve_ids
    from public.user_cards u join public.cards c on c.id=u.card_id
    cross join lateral (select public.auction_first_lr_copy_source(u.id) as source) badge
    where u.user_id=player and u.id=any(p_ids);
  is_new := not exists(select from public.user_cards where user_id=player and card_id=reward.id);
  if cardinality(reserve_ids)>0 then
    insert into public.black_market_stock as s
      (card_instance_id,source_user_id,card_id,rarity,is_shiny,is_evolved)
    select id,player,card_id,rarity,is_shiny,is_evolved from public.user_cards
      where user_id=player and id=any(reserve_ids)
    on conflict (card_instance_id) do update
      set source_user_id=excluded.source_user_id,recovered_at=clock_timestamp(),
          recovered_by=null,card_id=excluded.card_id,rarity=excluded.rarity,
          is_shiny=excluded.is_shiny,is_evolved=excluded.is_evolved
      where s.card_id is null;
    get diagnostics recovered=row_count;
    if recovered<>cardinality(reserve_ids) then raise exception 'ALTAR_INVALID'; end if;
    insert into public.admin_audit_logs(action,metadata)
      values ('black_market.recover',jsonb_build_object('automatic',true,
        'reason','altar_sacrifice','sourceUserId',player,'cardIds',reserve_ids,'lr',recovered,'ssr',0));
  end if;

  update public.user_profiles set featured_card_ids=array(
    select id from unnest(featured_card_ids) with ordinality as f(id,pos)
    where id<>all(p_ids) order by pos)
    where user_id=player and featured_card_ids && p_ids;
  update public.auctions a set card_snapshot=public.black_market_card_snapshot(
    u.id,u.card_id,u.rarity,u.is_shiny,u.is_evolved)
    from public.user_cards u where u.id=any(p_ids) and a.card_instance_id=u.id and a.card_snapshot is null;
  perform set_config('game.progress_action','sacrifice',true);
  delete from public.user_cards where user_id=player and id=any(p_ids);
  get diagnostics removed=row_count;
  if removed<>3 then raise exception 'ALTAR_INVALID'; end if;
  insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_first_owner)
    values(player,reward.id,tier,shiny,true) returning id into copy_id;
  receipt := jsonb_build_object(
    'isNew',is_new,'instanceId',copy_id,'id',reward.id,'name',reward.nom,'rarity',tier,
    'category',reward.categorie,'anime',reward.franchise,'image',reward.image_url,
    'shiny',shiny,'firstLrCopy',public.auction_first_lr_copy_source(copy_id)
  );
  insert into public.black_market_sacrifices(user_id,offerings,reward) values(player,offerings,receipt);
  return receipt;
end $$;

revoke all on function public.list_black_market_sacrifices(text,text,integer,text,text,text,boolean),
  public.sacrifice_black_market_cards(uuid[],boolean) from public,anon,service_role;
grant execute on function public.list_black_market_sacrifices(text,text,integer,text,text,text,boolean),
  public.sacrifice_black_market_cards(uuid[],boolean) to authenticated;
notify pgrst,'reload schema';

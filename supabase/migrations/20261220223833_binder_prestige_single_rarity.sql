begin;
set local lock_timeout='3s';

-- Count distinct required catalogue cards only, never copies or optional editions.
-- Stable group keys only. The umbrella KPOP binder and K/DA have separate budgets.
create function public.prestige_kpop_budget(k text)
returns integer language sql immutable strict set search_path='' as $$
  select case k
    when 'source:8c6bf3f361e5d70ae6e2d47abdd8fbc5b2f2741f4a34584a25b2c3a3200b9a44' then 2100 -- AESPA
    when 'source:cb1d29fb9044a28db5d398c55620cd84815eac19f8237f9027ac37bd5041471f' then 1600 -- BIGBANG
    when 'source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0' then 2500 -- BLACKPINK
    when 'source:fd18c0649dbfafda037d4a17a1c250274721f3bd3580f808129d96b8b1af7355' then 2500 -- BTS
    when 'source:d5ebd7f996e0a159148726310b29b71b9d1fc15a19e1ce93dd05141dfe8bb562' then 1700 -- EXO
    when 'source:3c2e65cb894ce6d25fd46258830af90f60d934a55759cab9a928f35654265109' then 1600 -- ITZY
    when 'source:cfbd0c2c235f5eb18824a196c86e1c0dbcc10affdc30bb1c0609c95039640d54' then 1700 -- LE SSERAFIM
    when 'source:e07466837b438afafbe97468ea1f252a09c892b15409e7919caad065da45ff1e' then 2500 -- NEWJEANS
    when 'source:bb0884c7a0de1a04510d7565fc96744ba66ddb81d597577be5c3ea8f7658c43c' then 2000 -- STRAY KIDS
    when 'source:a328ba6b3e02de5abca96dcfb5265dca4d2218569be8bbaf90683efc928f49c2' then 2500 -- TWICE
  end
$$;
revoke all on function public.prestige_kpop_budget(text) from public,anon,authenticated,service_role;

create function public.binder_prestige_limit(n bigint,lr bigint,ssr bigint,k text)
returns integer language sql immutable strict set search_path='' as $$
  select case when lr+ssr=0 then 0
    when n between 1 and 9 and lr>0 and public.prestige_kpop_budget(k) is not null then 3
    when lr=0 or ssr=0 then 1
    when n<10 then 2 else 3 end
$$;
revoke all on function public.binder_prestige_limit(bigint,bigint,bigint,text) from public,anon,authenticated,service_role;

-- Only rank 1 takes a selection. Retain any earlier second_card entitlements.
-- Internal only. Ignore optional event slots and never count two copies of
-- the same card. Legacy SSR fusions used is_shiny. LR Shiny alone is not Infinity.
create or replace function public.binder_prestige_progress(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  with required as materialized (
    select distinct l.card_id from public.catalogue_binder_links l
    where l.binder_key=p_key and l.counts_for_completion
  ), copies as (
    select u.card_id,bool_or(u.is_evolved) evolved,bool_or(u.is_shiny) shiny
    from public.user_cards u join required r using(card_id)
    where u.user_id=p_player group by u.card_id
  ), counts as (
    select count(*) total,count(o.card_id) owned,
      count(*) filter(where c.rarete_base='SSR') ssr,
      count(*) filter(where c.rarete_base='SSR' and (o.evolved or o.shiny)) ssr_inf,
      count(*) filter(where c.rarete_base='LR') lr,
      count(*) filter(where c.rarete_base='LR' and o.evolved) lr_inf
    from required r join public.cards c on c.id=r.card_id left join copies o using(card_id)
  )
  select case when ssr>0 or lr>0 then jsonb_build_object(
    'maxStage',public.binder_prestige_limit(total,lr,ssr,p_key),
    'masterTitleId',(select title_id from public.binder_master_titles where binder_key=p_key
      and public.binder_prestige_limit(total,lr,ssr,p_key)=3),
    'key',p_key,'stage',coalesce(p.stage,0),'first',p.first_card,'second',p.second_card,
    'total',total,'owned',owned,'ssr',ssr,'ssrInfinity',ssr_inf,'lr',lr,'lrInfinity',lr_inf,
    'ready',owned=total and coalesce(p.stage,0)<public.binder_prestige_limit(total,lr,ssr,p_key) and case coalesce(p.stage,0)
      when 0 then true
      when 1 then lr=lr_inf
      when 2 then ssr=ssr_inf and lr=lr_inf
      else false end)
    end
  from counts left join public.binder_prestige p on p.user_id=p_player and p.binder_key=p_key
$$;
revoke all on function public.binder_prestige_progress(uuid,text) from public,anon,authenticated,service_role;

create or replace function public.advance_binder_prestige(p_binder_key text,p_stage integer,p_card_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  player uuid:=auth.uid();
  chosen text:=public.canonical_binder_key(p_binder_key);
  progress jsonb;
  previous_stage integer;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$'
    or p_stage is null or p_stage not between 1 and 3 then raise exception 'INVALID_PRESTIGE'; end if;
  perform 1 from public.user_profiles where user_id=player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  progress:=public.binder_prestige_state(player,chosen);
  previous_stage:=(progress->>'stage')::int;
  if progress is null or not (progress->>'ready')::boolean or
     p_stage is distinct from previous_stage+1 or p_stage>(progress->>'maxStage')::int
    then raise exception 'PRESTIGE_NOT_READY'; end if;
  if (p_stage=1)<>(p_card_id is not null) or (p_stage=1 and not exists(
      select 1 from public.catalogue_binder_links l join public.user_cards u using(card_id)
      where l.binder_key=chosen and l.counts_for_completion and l.card_id=p_card_id and u.user_id=player
    )) then raise exception 'INVALID_PRESTIGE_CARD'; end if;
  if p_stage=1 then
    insert into public.binder_prestige(user_id,binder_key,stage,first_card) values(player,chosen,1,p_card_id);
  else
    update public.binder_prestige set stage=p_stage,updated_at=now()
      where user_id=player and binder_key=chosen and stage=previous_stage;
    if not found then raise exception 'PRESTIGE_NOT_READY'; end if;
  end if;
  return public.binder_prestige_state(player,chosen);
end $$;
revoke all on function public.advance_binder_prestige(text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.advance_binder_prestige(text,integer,uuid) to authenticated;

commit;

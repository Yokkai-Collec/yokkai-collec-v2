begin;
set local lock_timeout='3s';

-- Count distinct required catalogue cards only, never copies or optional editions.
create function public.binder_prestige_limit(n bigint,lr bigint,ssr bigint)
returns integer language sql immutable strict set search_path='' as $$
  select case when lr+ssr=0 then 0 when lr=0 or ssr=0 then 1
    when n<10 then 2 else 3 end
$$;
revoke all on function public.binder_prestige_limit(bigint,bigint,bigint) from public,anon,authenticated,service_role;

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
    'maxStage',public.binder_prestige_limit(total,lr,ssr),
    'masterTitleId',(select title_id from public.binder_master_titles where binder_key=p_key
      and public.binder_prestige_limit(total,lr,ssr)=3),
    'key',p_key,'stage',coalesce(p.stage,0),'first',p.first_card,'second',p.second_card,
    'total',total,'owned',owned,'ssr',ssr,'ssrInfinity',ssr_inf,'lr',lr,'lrInfinity',lr_inf,
    'ready',owned=total and coalesce(p.stage,0)<public.binder_prestige_limit(total,lr,ssr) and case coalesce(p.stage,0)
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
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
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

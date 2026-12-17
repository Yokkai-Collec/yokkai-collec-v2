begin;
set local lock_timeout='3s';

-- Cosmetic unlocks belong to an account and a canonical binder, never to a
-- transferable user_cards row. Catalogue ids also survive copy replacement.
create table public.binder_prestige (
  user_id uuid not null references auth.users(id) on delete cascade,
  binder_key text not null,
  stage integer not null check(stage between 1 and 3),
  first_card uuid not null,
  second_card uuid check(second_card <> first_card),
  updated_at timestamptz not null default now(),
  primary key(user_id,binder_key)
);
alter table public.binder_prestige enable row level security;
revoke all on public.binder_prestige from public,anon,authenticated,service_role;
create trigger account_deletion_write_guard before insert or update or delete on public.binder_prestige
  for each statement execute function public.guard_deleted_account();
create trigger account_deletion_reference_guard before insert or update on public.binder_prestige
  for each row execute function public.guard_deleted_account();

-- Internal only. Ignore optional event slots and never count two copies of
-- the same card. Legacy SSR fusions used is_shiny. LR Shiny alone is not Infinity.
create function public.binder_prestige_state(p_player uuid,p_key text)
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
  select case when ssr>0 then jsonb_build_object(
    'key',p_key,'stage',coalesce(p.stage,0),'first',p.first_card,'second',p.second_card,
    'total',total,'owned',owned,'ssr',ssr,'ssrInfinity',ssr_inf,'lr',lr,'lrInfinity',lr_inf,
    'ready',owned=total and case coalesce(p.stage,0)
      when 0 then true when 1 then ssr=ssr_inf when 2 then ssr=ssr_inf and lr=lr_inf else false end)
    end
  from counts left join public.binder_prestige p on p.user_id=p_player and p.binder_key=p_key
$$;
revoke all on function public.binder_prestige_state(uuid,text) from public,anon,authenticated,service_role;

create function public.advance_binder_prestige(p_binder_key text,p_stage integer,p_card_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
  player uuid:=auth.uid();
  chosen text:=public.canonical_binder_key(p_binder_key);
  progress jsonb;
  needs_card boolean;
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$'
    or p_stage is null or p_stage not between 1 and 3 then raise exception 'INVALID_PRESTIGE'; end if;
  perform 1 from public.user_profiles where user_id=player for update;
  if not found then raise exception 'PROFILE_MISSING'; end if;
  progress:=public.binder_prestige_state(player,chosen);
  if progress is null or not (progress->>'ready')::boolean or (progress->>'stage')::int+1<>p_stage
    then raise exception 'PRESTIGE_NOT_READY'; end if;
  -- Single-card binders can advance without trying to choose the same card twice.
  needs_card:=p_stage=1 or (p_stage=2 and (progress->>'total')::int>1);
  if needs_card<>(p_card_id is not null) or (needs_card and (
    p_card_id is not distinct from (progress->>'first')::uuid or not exists(
      select 1 from public.catalogue_binder_links l join public.user_cards u using(card_id)
      where l.binder_key=chosen and l.counts_for_completion and l.card_id=p_card_id and u.user_id=player
    ))) then raise exception 'INVALID_PRESTIGE_CARD'; end if;
  if p_stage=1 then
    insert into public.binder_prestige(user_id,binder_key,stage,first_card) values(player,chosen,1,p_card_id);
  else
    update public.binder_prestige set stage=p_stage,updated_at=now(),
      second_card=case when p_stage=2 then p_card_id else second_card end
      where user_id=player and binder_key=chosen and stage=p_stage-1;
    if not found then raise exception 'PRESTIGE_NOT_READY'; end if;
  end if;
  return public.binder_prestige_state(player,chosen);
end $$;
revoke all on function public.advance_binder_prestige(text,integer,uuid) from public,anon,authenticated,service_role;
grant execute on function public.advance_binder_prestige(text,integer,uuid) to authenticated;

-- Preserve the existing owner visibility checks. Only the open binder needs
-- live counts. The album list reads persisted badges for its bounded page.
do $patch$
declare fn regprocedure; source text; marker text;
begin
  foreach fn in array array[
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer)'::regprocedure,
    'public.get_binder_albums_page(uuid,text,text,boolean,integer,integer,boolean)'::regprocedure
  ] loop
    source:=pg_get_functiondef(fn);
    marker:=$m$jsonb_build_object('binderKey',binder_key,$m$;
    -- Both the cached path and the live catalogue fallback build each tile.
    if array_length(string_to_array(source,marker),1)<>3 then raise exception 'PRESTIGE_ALBUM_PATCH'; end if;
    execute replace(source,marker,$body$coalesce((select jsonb_build_object('prestigeStage',bp.stage)
      from public.binder_prestige bp where bp.user_id=owner_id and bp.binder_key=page.binder_key),'{}'::jsonb) ||
      jsonb_build_object('binderKey',binder_key,$body$);
  end loop;
  source:=pg_get_functiondef('public.get_binder_cards_page(uuid,text,text,text,text,boolean,integer,integer,text)'::regprocedure);
  marker:=$m$'binderTotal',$m$;
  if array_length(string_to_array(source,marker),1)<>2 then raise exception 'PRESTIGE_CARDS_PATCH'; end if;
  execute replace(source,marker,$body$'prestige',case when owner_id=auth.uid() then public.binder_prestige_state(owner_id,chosen)
    else public.binder_prestige_state(owner_id,chosen)-'settled' end,'binderTotal',$body$);
  source:=pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker:='return result;';
  if array_length(string_to_array(source,marker),1)<>2 then raise exception 'PRESTIGE_EXPORT_PATCH'; end if;
  execute replace(source,marker,$body$
    result:=result || jsonb_build_object('binder_prestige',coalesce(
      (select jsonb_agg(to_jsonb(p)-'user_id' order by p.binder_key)
       from public.binder_prestige p where p.user_id=p_user_id),'[]'::jsonb));
    return result;
  $body$);
end $patch$;
notify pgrst,'reload schema';
commit;

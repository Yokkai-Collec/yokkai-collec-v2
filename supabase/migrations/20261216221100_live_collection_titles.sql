begin;
set local lock_timeout='3s';

-- Titles and frames share one live check. An empty or retired binder
-- never qualifies. Optional cards and extra copies are irrelevant.
create function public.prestige_binder_complete(player uuid,k text)
returns boolean language sql stable strict set search_path='' as $$
  select exists(select 1 from public.catalogue_binder_links where binder_key=k and counts_for_completion)
    and not exists(
      select 1 from public.catalogue_binder_links l
      where l.binder_key=k and l.counts_for_completion and not exists(
        select 1 from public.user_cards u where u.user_id=player and u.card_id=l.card_id
      )
    );
$$;
revoke all on function public.prestige_binder_complete(uuid,text) from public,anon,authenticated,service_role;

-- Keep the original unlock, seen state, equipped preference and payment
-- receipt. Visibility and equipping follow the current catalogue and copies.
-- This also covers a new card added after completion and avoids transient
-- revocations during a fusion (delete inputs, insert output).
create function public.collection_title_available(player uuid, title text)
returns boolean language plpgsql stable strict set search_path='' as $$
declare
  k text;
  cat text;
begin
  if title !~ '^(full_|master_)' then return true; end if;
  if title like 'master\_%' then
    select binder_key into k from public.binder_master_titles where title_id=title;
  else
    select completion_key,completion_name into k,cat from public.player_title_catalog where id=title;
  end if;
  if k is null then return false; end if;
  if k like 'category:%' then
    return exists(select 1 from public.cards where categorie=cat) and not exists(
      select 1 from public.cards c where c.categorie=cat and not exists(
        select 1 from public.user_cards u where u.user_id=player and u.card_id=c.id
      )
    );
  end if;
  return public.prestige_binder_complete(player,k);
end;
$$;
revoke all on function public.collection_title_available(uuid,text) from public,anon,authenticated,service_role;

create or replace function public.billing_profile_cosmetics(p_user uuid) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('active', paid, 'style', case when paid then
    coalesce((select style from public.profile_customizations where user_id = p_user), '{}'::jsonb)
    else '{}'::jsonb end,
    'titleId', coalesce((select title_id from public.player_equipped_titles where user_id = p_user
      and public.collection_title_available(p_user,title_id)), 'collector'))
    || loyalty.info
    || coalesce((select case
         when badge_month <= (loyalty.info->>'proMonths')::integer
           then jsonb_build_object('proBadgeMonth', badge_month)
         -- Check the wearer's current role, never the viewer's. An expired
         -- subscription or revoked role must immediately hide the override.
         when exists (select 1 from public.admin_users where user_id=p_user)
           then jsonb_build_object('proBadgeMonth', badge_month, 'proBadgeOverride', true)
       end
       from public.pro_badge_preferences where user_id=p_user and paid),'{}'::jsonb)
  from (select public.billing_has_game_pro(p_user) paid) membership
  cross join lateral (
    select case when paid then public.pro_loyalty_months(p_user) else '{}'::jsonb end as info offset 0
  ) loyalty;
$$;
revoke all on function public.billing_profile_cosmetics(uuid) from public, anon, authenticated;
grant execute on function public.billing_profile_cosmetics(uuid) to service_role;

-- Preserve the function identity used by Storage policies and the existing
-- privacy, block and membership projection.
create or replace function public.get_profile(p_identifier text default null) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare result jsonb; owner_id uuid; cosmetics jsonb;
begin
  result := public.billing_base_get_profile(p_identifier);
  owner_id := (result->>'id')::uuid;
  cosmetics := public.billing_profile_cosmetics(owner_id);
  result := result || jsonb_build_object('isPro', (cosmetics->>'active')::boolean, 'profileStyle', cosmetics);
  result := result || jsonb_build_object('titleId', cosmetics->>'titleId');
  if owner_id = auth.uid() then
    with available as materialized (
      select 'collector'::text as title_id,false as fresh
      union all
      select u.title_id,u.seen_at is null from public.player_title_unlocks u
        where u.user_id=owner_id and u.title_id<>'collector'
          and public.collection_title_available(owner_id,u.title_id)
    )
    select result || jsonb_build_object(
      'unlockedTitleIds',jsonb_agg(title_id order by title_id),
      'unseenTitleIds',coalesce(jsonb_agg(title_id order by title_id) filter(where fresh),'[]'::jsonb)
    ) into result from available;
  end if;
  return result;
end;
$$;
revoke all on function public.get_profile(text) from public, anon, authenticated;
grant execute on function public.get_profile(text) to authenticated;

create or replace function public.equip_player_title(p_title_id text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare player uuid := auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text, 0));
  if exists(select 1 from public.account_deletion_log where user_id = player) then
    raise exception 'ACCOUNT_DELETED';
  end if;
  perform public.get_profile(null);
  if p_title_id = 'collector' then
    delete from public.player_equipped_titles where user_id = player;
  else
    if p_title_id is null or not exists(
      select 1 from public.player_title_unlocks where user_id = player and title_id = p_title_id
        and public.collection_title_available(player,p_title_id)
    ) then raise exception 'TITLE_NOT_UNLOCKED'; end if;
    insert into public.player_equipped_titles(user_id, title_id) values(player, p_title_id)
      on conflict(user_id) do update set title_id = excluded.title_id;
  end if;
  return p_title_id;
end;
$$;
revoke all on function public.equip_player_title(text) from public, anon, authenticated;
revoke all on function public.equip_player_title(text) from service_role;

commit;

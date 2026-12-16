begin;
set local lock_timeout = '3s';

create or replace function public.equip_pro_badge(p_month integer) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text,0));
  if not public.billing_has_game_pro(player) then raise exception 'PRO_REQUIRED'; end if;
  if p_month is null then
    delete from public.pro_badge_preferences where user_id=player;
  else
    if p_month not between 0 and 12 or (
      p_month > (public.pro_loyalty_months(player)->>'proMonths')::integer
      and not public.is_current_user_admin()
    ) then
      raise exception 'PRO_BADGE_LOCKED';
    end if;
    insert into public.pro_badge_preferences(user_id,badge_month) values(player,p_month)
      on conflict (user_id) do update set badge_month=excluded.badge_month;
  end if;
  return p_month;
end $$;
revoke all on function public.equip_pro_badge(integer) from public, anon, authenticated, service_role;
grant execute on function public.equip_pro_badge(integer) to authenticated;


create or replace function public.billing_profile_cosmetics(p_user uuid) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('active', paid, 'style', case when paid then
    coalesce((select style from public.profile_customizations where user_id = p_user), '{}'::jsonb)
    else '{}'::jsonb end,
    'titleId', coalesce((select title_id from public.player_equipped_titles where user_id = p_user), 'collector'))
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

-- Carry the validated override through the existing seller and bid projections.
do $auction$
declare
  source text := pg_get_functiondef('public.get_auction(uuid)'::regprocedure);
  seller constant text := '''sellerProBadgeMonth'',seller_badge.info->''proBadgeMonth'',';
  bidder constant text := '''proBadgeMonth'',loyal.info->''proBadgeMonth'',';
begin
  if array_length(string_to_array(source,seller),1) <> 2
     or array_length(string_to_array(source,bidder),1) <> 2 then
    raise exception 'PRO_BADGE_AUCTION_PATCH_MISMATCH';
  end if;
  source := replace(source, seller, seller || '''sellerProBadgeOverride'',seller_badge.info->''proBadgeOverride'',');
  execute replace(source, bidder, bidder || '''proBadgeOverride'',loyal.info->''proBadgeOverride'',');
end;
$auction$;

notify pgrst, 'reload schema';
commit;

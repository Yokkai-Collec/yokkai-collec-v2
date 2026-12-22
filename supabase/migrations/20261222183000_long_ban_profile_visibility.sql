begin;
set local lock_timeout = '5s';

-- The existing Auth trigger maintains this clock even when the black market
-- is disabled. It clears on unban and restarts for a new permanent ban.
-- Compare elapsed hours so a DST change cannot shorten the waiting period.
create function public.is_long_banned(p_user_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (
    select from public.black_market_bans b
    where b.user_id = p_user_id and b.banned_at < now() - interval '336 hours'
  )
$$;
revoke all on function public.is_long_banned(uuid) from public, anon, authenticated, service_role;

-- Apply the same filter before pagination and aggregation, including to the
-- friends embedded in another profile. Preserve all deletion/privacy checks,
-- RPC signatures, existing grants and admin moderation access.
do $migration$
declare patch record; src text;
begin
  for patch in select * from (values
    ('public.billing_base_get_profile(text)',
     'if not found or exists(select from public.account_deletion_log where user_id=target.user_id)',
     'if not found or public.is_long_banned(target.user_id) or exists(select from public.account_deletion_log where user_id=target.user_id)', 1),
    ('public.get_public_profile(uuid)', 'where p.user_id=p_user_id and not exists',
     'where p.user_id=p_user_id and not public.is_long_banned(p.user_id) and not exists', 1),
    ('public.search_users(text)', 'and user_id<>player_id and pseudo ilike',
     'and user_id<>player_id and not public.is_long_banned(user_id) and pseudo ilike', 1),
    ('public.get_friendships_page(jsonb,integer)', 'join public.user_profiles p on not exists',
     'join public.user_profiles p on not public.is_long_banned(p.user_id) and not exists', 1),
    ('public.get_friendships()', 'join public.user_profiles p on not exists',
     'join public.user_profiles p on not public.is_long_banned(p.user_id) and not exists', 3),
    ('public.billing_base_get_profile(text)', 'join public.user_profiles p on not exists',
     'join public.user_profiles p on not public.is_long_banned(p.user_id) and not exists', 1),
    ('public.get_profile_active_auctions(uuid,jsonb,integer)',
     'if exists(select 1 from public.account_deletion_log where user_id in(viewer,p_owner_id))',
     'if public.is_long_banned(p_owner_id) or exists(select 1 from public.account_deletion_log where user_id in(viewer,p_owner_id))', 1),
    -- Stale links and requests must not allow a new friendship while hidden.
    ('public.send_friend_request(uuid)', 'if p_friend_id is null or p_friend_id=player_id then',
     'if p_friend_id is null or p_friend_id=player_id or public.is_long_banned(p_friend_id) then', 1),
    ('public.respond_friend_request(uuid,boolean)', 'if not found or p_accept is null then',
     'if not found or p_accept is null or (p_accept and public.is_long_banned(sender_id)) then', 1)
  ) as patches(signature,needle,replacement,n)
  loop
    src := pg_get_functiondef(patch.signature::regprocedure);
    if length(src) - length(replace(src,patch.needle,'')) <> length(patch.needle)*patch.n then
      raise exception 'Unexpected definition for %',patch.signature;
    end if;
    execute replace(src,patch.needle,patch.replacement);
  end loop;
end;
$migration$;

-- Also protect the direct collection, binder and featured-item RPCs.
create or replace function public.can_view_collection(p_viewer uuid,p_owner uuid)
returns boolean language sql stable security definer set search_path='' as $$
  select p_viewer=p_owner or (
    not public.is_long_banned(p_owner) and (
      coalesce((select is_public from public.user_profiles where user_id=p_owner),false)
      or public.friendship_state(p_viewer,p_owner)='accepted'
    )
  )
$$;

commit;

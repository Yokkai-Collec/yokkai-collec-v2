begin;
set local lock_timeout='3s';

create or replace function public.send_friend_request(p_friend_id uuid)
returns uuid language plpgsql volatile security definer set search_path='' as $$
declare player_id uuid:=auth.uid(); request_id uuid; checked_at timestamptz;
begin
  perform public.assert_player_not_banned();
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if p_friend_id is null or p_friend_id=player_id then raise exception 'ACTION_UNAVAILABLE' using errcode='P0001'; end if;
  perform public.lock_friend_request_pair(player_id,p_friend_id);
  if exists(select 1 from public.user_blocks where blocker_id=p_friend_id and blocked_id=player_id) then
    raise exception 'ACTION_UNAVAILABLE' using errcode='P0001', detail='FRIEND_REQUEST_BLOCKED_BY_TARGET';
  end if;
  if public.users_blocked(player_id,p_friend_id) or not exists(select 1 from public.user_profiles where user_id=p_friend_id)
    then raise exception 'ACTION_UNAVAILABLE' using errcode='P0001'; end if;
  if exists(select 1 from public.account_deletion_log where user_id in(player_id,p_friend_id)) then
    raise exception 'ACCOUNT_DELETED' using errcode='P0001'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('friend-request-sender:'||player_id::text,0));
  checked_at:=clock_timestamp();
  if exists(select 1 from public.friendships where (user_id=player_id and friend_id=p_friend_id)
    or (user_id=p_friend_id and friend_id=player_id)) then raise exception 'FRIENDSHIP_EXISTS' using errcode='P0001'; end if;
  delete from public.friend_request_events where user_id=player_id and occurred_at<=checked_at-interval '24 hours';
  if exists(select 1 from public.friend_request_events where user_id=player_id and friend_id=p_friend_id
    and kind='closed' and occurred_at>checked_at-interval '24 hours') then
    raise exception 'FRIEND_REQUEST_COOLDOWN' using errcode='P0001'; end if;
  if (select count(*) from public.friend_request_events where user_id=player_id and kind='sent'
    and occurred_at>checked_at-interval '24 hours')>=30 then
    raise exception 'FRIEND_REQUEST_LIMIT' using errcode='P0001'; end if;
  insert into public.friendships(user_id,friend_id) values(player_id,p_friend_id) returning id into request_id;
  insert into public.friend_request_events values(player_id,p_friend_id,'sent',clock_timestamp());
  return request_id;
exception when unique_violation then raise exception 'FRIENDSHIP_EXISTS' using errcode='P0001';
end; $$;

commit;

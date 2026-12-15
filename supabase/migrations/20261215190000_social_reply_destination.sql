begin;
set local lock_timeout='3s';

-- Resolve an alert only for its recipient. Grouped post alerts point to the
-- latest direct reply by the recorded actor, never to a later nested comment.
create function public.get_social_reply(p_notification_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid := auth.uid();
  note public.notifications%rowtype;
  target public.wall_post_replies%rowtype;
  post jsonb;
  activity jsonb;
begin
  perform public.assert_player_not_banned();
  select * into note from public.notifications
    where id=p_notification_id and user_id=viewer
      and type in ('wall_post_reply','wall_reply_received','wall_reply_mention');
  if not found or not public.wall_reply_author_visible(note.actor_user_id) then return null; end if;

  if note.type='wall_post_reply' then
    select r.* into target from public.wall_post_replies r
      join public.profile_wall_posts w on w.id=r.post_id
      where r.post_id=note.reference_id and w.user_id=viewer and r.user_id=note.actor_user_id
        and r.parent_reply_id is null and r.created_at<=note.created_at
      order by r.created_at desc,r.id desc limit 1;
  else
    select r.* into target from public.wall_post_replies r
      where r.id=note.reference_id and r.user_id=note.actor_user_id
        and (note.type='wall_reply_mention' or exists(
          select 1 from public.wall_post_replies parent where parent.id=r.parent_reply_id
            and parent.post_id=r.post_id and parent.user_id=viewer));
  end if;
  if target.id is null or not public.wall_post_interaction_allowed(viewer,target.post_id)
    or not public.wall_post_interaction_allowed(target.user_id,target.post_id)
  then return null; end if;

  select jsonb_build_object('id',w.id,'text',w.body,'createdAt',w.created_at,
    'hasMedia',w.media_path is not null,'gifUrl',w.gif_url,'isMe',viewer=w.user_id,
    'author',jsonb_build_object('id',w.user_id,'name',p.pseudo,'avatarUrl',p.avatar_url,
      'profileStyle',public.billing_profile_cosmetics(w.user_id)))
  into post from public.profile_wall_posts w join public.user_profiles p on p.user_id=w.user_id
    where w.id=target.post_id;

  -- Keep the regular cursor and prepend the target's ancestry as context when
  -- the reply is older than the first page. No scan through the entire feed.
  activity:=public.get_wall_post_activity(target.post_id);
  if not ((activity->'items') || (activity->'threadContext')) @> jsonb_build_array(jsonb_build_object('id',target.id)) then
    declare
      older jsonb := public.get_wall_post_activity(target.post_id,target.created_at+interval '1 microsecond','00000000-0000-0000-0000-000000000000');
      context jsonb;
    begin
      with recursive candidates as (
        select value item from jsonb_array_elements((older->'items') || (older->'threadContext'))
      ), chain as (
        select item from candidates where item->>'id'=target.id::text
        union
        select c.item from candidates c join chain child on c.item->>'id'=child.item->>'parentId'
      ) select jsonb_agg(item) into context from chain;
      if context is null then return null; end if;
      activity:=jsonb_set(activity,'{threadContext}',(activity->'threadContext') || context);
    end;
  end if;
  return jsonb_build_object('post',post,'replyId',target.id,'activity',activity);
end;
$$;
revoke all on function public.get_social_reply(uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_social_reply(uuid) to authenticated;
notify pgrst,'reload schema';
commit;

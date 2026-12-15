begin;
set local lock_timeout='3s';

-- Read names only on demand. Apply the same visibility predicate as the counts.
create function public.get_wall_reaction_players(p_post_id uuid, p_filter text default null, p_after uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform public.wall_interaction_owner(p_post_id);
  with actions as (
    select user_id, 'like' as kind from public.wall_post_likes
    where post_id=p_post_id and (p_after is null or user_id>p_after)
    union all
    select user_id, emoji from public.wall_post_reactions
    where post_id=p_post_id and (p_after is null or user_id>p_after)
  ), players as (
    select user_id, array_agg(kind order by (kind='like') desc,kind) as kinds
    from actions
    group by user_id
    having (p_filter is null or bool_or(kind=p_filter)) and public.wall_actor_visible(user_id)
    order by user_id limit 41
  )
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.user_id,'name',p.pseudo,'avatarUrl',p.avatar_url,'kinds',a.kinds
    ) order by a.user_id)
    from (select * from players order by user_id limit 40) a
    join public.user_profiles p on p.user_id=a.user_id),'[]'::jsonb),
    'more',(select count(*)>40 from players)
  ) into result;
  return result;
end;
$$;
revoke all on function public.get_wall_reaction_players(uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_wall_reaction_players(uuid,text,uuid) to authenticated;
notify pgrst,'reload schema';
commit;

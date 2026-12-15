begin;
set local lock_timeout='3s';

-- A like is a separate choice from the heart emoji. Reply IDs never double as post IDs.
create table public.wall_reply_reactions (
  reply_id uuid not null references public.wall_post_replies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  emoji text not null check (emoji in ('like','thumbs-up','heart','fire','laugh','eyes','sparkles','hundred','party','eggplant',
    'smile','heart-eyes','wow','cry','mind-blown','cool','skull','thinking','salute','clap','raised-hands','handshake','diamond','heart-hands','trophy','star')),
  created_at timestamptz not null default clock_timestamp(),
  primary key(reply_id,user_id,emoji)
);
create index wall_reply_reactions_user on public.wall_reply_reactions(user_id);
alter table public.wall_reply_reactions enable row level security;
revoke all on public.wall_reply_reactions from public,anon,authenticated,service_role;

-- Only called on replies from the authorized page or after checking both parent and author.
create function public.wall_reply_feedback(p_reply_id uuid) returns jsonb
language sql stable set search_path='' as $$
  select jsonb_build_object(
    'likes',coalesce(max(n) filter(where emoji='like'),0),
    'likedByMe',coalesce(bool_or(mine) filter(where emoji='like'),false),
    'reactions',coalesce(jsonb_agg(jsonb_build_object('emoji',emoji,'count',n,'reactedByMe',mine)
      order by n desc,emoji) filter(where emoji<>'like'),'[]'::jsonb))
  from (select emoji,count(*) n,bool_or(user_id=auth.uid()) mine
    from public.wall_reply_reactions where reply_id=p_reply_id and public.wall_actor_visible(user_id)
    group by emoji) counts
$$;
revoke all on function public.wall_reply_feedback(uuid) from public,anon,authenticated,service_role;

-- Include counts in the existing batched read, also for older parents reached by notifications.
create or replace function public.get_wall_post_activity(p_post_id uuid,p_before timestamptz default null,p_before_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; section text; enriched jsonb;
begin
  result:=public.get_wall_post_activity_without_reactions(p_post_id,p_before,p_before_id);
  result:=result || jsonb_build_object(
    'reactions',coalesce((select jsonb_agg(jsonb_build_object('emoji',emoji,'count',n,'reactedByMe',mine) order by n desc,emoji)
      from (select emoji,count(*) n,bool_or(user_id=auth.uid()) mine from public.wall_post_reactions
        where post_id=p_post_id and public.wall_actor_visible(user_id) group by emoji) counts),'[]'::jsonb));
  foreach section in array array['items','threadContext'] loop
    if jsonb_array_length(result->section)>0 then
      select jsonb_agg(item || jsonb_build_object('feedback',public.wall_reply_feedback((item->>'id')::uuid)) order by pos)
      into enriched from jsonb_array_elements(result->section) with ordinality as replies(item,pos);
      result:=jsonb_set(result,array[section],enriched);
    end if;
  end loop;
  return result;
end; $$;
revoke all on function public.get_wall_post_activity(uuid,timestamptz,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_wall_post_activity(uuid,timestamptz,uuid) to authenticated;

create function public.set_wall_reply_reaction(p_post_id uuid,p_reply_id uuid,p_emoji text,p_reacted boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:'||auth.uid()::text,0));
  perform pg_advisory_xact_lock(hashtextextended('wall-interactions:'||auth.uid()::text,0));
  perform public.wall_interaction_owner(p_post_id);
  perform 1 from public.wall_post_replies r where r.id=p_reply_id and r.post_id=p_post_id
    and public.wall_reply_author_visible(r.user_id) for share;
  if not found then raise exception 'WALL_REPLY_UNAVAILABLE'; end if;
  if p_reacted is null or p_emoji is null then raise exception 'WALL_REACTION_INVALID'; end if;
  if p_reacted then
    insert into public.wall_reply_reactions(reply_id,user_id,emoji)
      values(p_reply_id,auth.uid(),p_emoji) on conflict do nothing;
    if p_emoji<>'like' and (select count(*) from public.wall_reply_reactions where reply_id=p_reply_id
      and user_id=auth.uid() and emoji<>'like')>8 then raise exception 'WALL_REACTION_LIMIT'; end if;
  else
    delete from public.wall_reply_reactions where reply_id=p_reply_id and user_id=auth.uid() and emoji=p_emoji;
  end if;
  return public.wall_reply_feedback(p_reply_id);
exception when check_violation then raise exception 'WALL_REACTION_INVALID';
end; $$;
revoke all on function public.set_wall_reply_reaction(uuid,uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_wall_reply_reaction(uuid,uuid,text,boolean) to authenticated;

create function public.get_wall_reply_reaction_players(p_post_id uuid,p_reply_id uuid,p_filter text default null,p_after uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform public.wall_interaction_owner(p_post_id);
  if not exists(select 1 from public.wall_post_replies r where r.id=p_reply_id and r.post_id=p_post_id
    and public.wall_reply_author_visible(r.user_id)) then raise exception 'WALL_REPLY_UNAVAILABLE'; end if;
  with players as (
    select user_id, array_agg(emoji order by (emoji='like') desc,emoji) as kinds
    from public.wall_reply_reactions
    where reply_id=p_reply_id and (p_after is null or user_id>p_after)
    group by user_id
    having (p_filter is null or bool_or(emoji=p_filter)) and public.wall_actor_visible(user_id)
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
end; $$;
revoke all on function public.get_wall_reply_reaction_players(uuid,uuid,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.get_wall_reply_reaction_players(uuid,uuid,text,uuid) to authenticated;

create or replace function public.cleanup_wall_reactions() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  delete from public.wall_post_reactions where user_id=new.user_id;
  delete from public.wall_reply_reactions where user_id=new.user_id;
  return new;
end; $$;
revoke all on function public.cleanup_wall_reactions() from public,anon,authenticated,service_role;

-- Extend the current export without adding a delegation layer.
do $export$
declare
  source text := pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker constant text := 'return result;';
begin
  if array_length(string_to_array(source,marker),1) <> 2 then
    raise exception 'REPLY_REACTION_EXPORT_PATCH_MISMATCH';
  end if;
  execute replace(source,marker,$body$
  result:=result || jsonb_build_object('wall_reply_reactions',coalesce((
    select jsonb_agg(to_jsonb(r)) from (select reply_id,emoji,created_at from public.wall_reply_reactions
      where user_id=p_user_id limit 100001) r),'[]'::jsonb));
  if (select coalesce(sum(case when jsonb_typeof(value)='array' then jsonb_array_length(value)
    when jsonb_typeof(value)='object' then 1 else 0 end),0) from jsonb_each(result))>100000
    or octet_length(result::text)>26214400 then raise exception 'EXPORT_TOO_LARGE'; end if;
  return result;
  $body$);
end;
$export$;
notify pgrst,'reload schema';
commit;

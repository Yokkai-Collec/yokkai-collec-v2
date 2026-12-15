begin;
set local lock_timeout='3s';

alter table public.wall_reply_reactions drop constraint wall_reply_reactions_emoji_check;
alter table public.wall_reply_reactions add constraint wall_reply_reactions_emoji_check
  check (emoji in ('like','thumbs-up','heart','fire','laugh','point-laugh','eyes','sparkles','hundred','party','eggplant',
    'smile','heart-eyes','wow','cry','mind-blown','cool','skull','thinking','salute','clap','raised-hands','handshake','diamond','heart-hands','trophy','star'));

alter table public.wall_post_reactions drop constraint wall_post_reactions_emoji_check;
alter table public.wall_post_reactions add constraint wall_post_reactions_emoji_check
  check(emoji=any(array['thumbs-up','heart','fire','laugh','point-laugh','eyes','sparkles','hundred','party','eggplant',
    'smile','heart-eyes','wow','cry','mind-blown','cool','skull','thinking','salute','clap','raised-hands','handshake','diamond','heart-hands','trophy','star']));

create or replace function public.set_wall_post_reaction(p_post_id uuid,p_emoji text,p_reacted boolean) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:'||auth.uid()::text,0));
  perform pg_advisory_xact_lock(hashtextextended('wall-interactions:'||auth.uid()::text,0));
  perform public.wall_interaction_owner(p_post_id);
  if p_reacted is null or p_emoji is null or p_emoji<>all(array['thumbs-up','heart','fire','laugh','point-laugh','eyes','sparkles','hundred','party','eggplant',
    'smile','heart-eyes','wow','cry','mind-blown','cool','skull','thinking','salute','clap','raised-hands','handshake','diamond','heart-hands','trophy','star'])
    then raise exception 'WALL_REACTION_INVALID'; end if;
  if p_reacted then
    if not exists(select 1 from public.wall_post_reactions where post_id=p_post_id and user_id=auth.uid() and emoji=p_emoji)
      and (select count(*) from public.wall_post_reactions where post_id=p_post_id and user_id=auth.uid())>=8
      then raise exception 'WALL_REACTION_LIMIT'; end if;
    insert into public.wall_post_reactions(post_id,user_id,emoji) values(p_post_id,auth.uid(),p_emoji) on conflict do nothing;
  else delete from public.wall_post_reactions where post_id=p_post_id and user_id=auth.uid() and emoji=p_emoji; end if;
  return public.get_wall_post_activity(p_post_id);
end; $$;
revoke all on function public.set_wall_post_reaction(uuid,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.set_wall_post_reaction(uuid,text,boolean) to authenticated;

notify pgrst,'reload schema';
commit;

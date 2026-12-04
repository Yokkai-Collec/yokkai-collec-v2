begin;
set local lock_timeout = '5s';

create or replace function public.get_christmas_tree_chat() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  season public.christmas_event%rowtype;
  today date := public.christmas_day(statement_timestamp());
  can_post boolean;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into season from public.christmas_event where singleton;
  if not found then raise exception 'CHRISTMAS_CLOSED'; end if;
  can_post := today >= season.starts_on and today < season.ends_on
    and exists(select 1 from public.christmas_tree_contributions where user_id = player);

  return (
    with visible_messages as materialized (
      select m.id, m.user_id, m.message, m.gif_url, m.created_at
      from public.christmas_tree_messages m
      where m.user_id = player or not public.users_blocked(player, m.user_id)
      order by m.created_at desc, m.id desc limit 60
    ), recent_donors as (
      select d.user_id from public.christmas_tree_contributions d
      where can_post and not public.users_blocked(player, d.user_id)
      group by d.user_id
      order by max(d.created_at) desc, d.user_id limit 40
    ), visible_players as (
      select user_id from recent_donors union select user_id from visible_messages
    ), identities as materialized (
      select p.user_id, p.pseudo, jsonb_build_object(
        'userId', p.user_id, 'pseudo', p.pseudo, 'avatarUrl', p.avatar_url,
        'mine', p.user_id = player, 'profileStyle', public.billing_profile_cosmetics(p.user_id)
      ) as identity
      from visible_players v join public.user_profiles p on p.user_id = v.user_id
    )
    select jsonb_build_object(
      'canWrite', can_post,
      'canPost', can_post,
      'participants', case when can_post then coalesce((
        select jsonb_agg(i.identity order by lower(i.pseudo), i.user_id) from identities i
      ), '[]'::jsonb) else '[]'::jsonb end,
      'messages', coalesce((
        select jsonb_agg(i.identity || jsonb_build_object(
          'id', m.id, 'message', m.message, 'gifUrl', m.gif_url, 'createdAt', m.created_at
        ) order by m.created_at, m.id)
        from visible_messages m join identities i on i.user_id = m.user_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

-- Players who can read a message can report it. Sending still requires a donation.
do $migration$
declare
  definition text := replace(pg_get_functiondef('public.report_user(uuid,text,text,uuid,text,boolean)'::regprocedure), chr(13), '');
  donor_filter text := $old$        and not public.users_blocked(player_id,p_user_id)
        and exists(select from public.christmas_tree_contributions where user_id=player_id);$old$;
begin
  if strpos(definition, donor_filter) = 0 then
    raise exception 'Christmas chat reporting patch missing';
  end if;
  execute replace(definition, donor_filter, '        and not public.users_blocked(player_id,p_user_id);');
end;
$migration$;

notify pgrst, 'reload schema';
commit;

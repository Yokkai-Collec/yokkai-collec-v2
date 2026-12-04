begin;

create or replace function public.get_christmas_tree() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  season public.christmas_event%rowtype;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  select * into season from public.christmas_event where singleton;
  if not found then return null; end if;
  return (
    with ranking as (
      select r.place, r.user_id, r.total from public.rank_christmas_tree_donors() r where season.tree_ranked_at is null
      union all
      select s.place, s.user_id, s.total from public.christmas_tree_standings s where season.tree_ranked_at is not null
    ), podium_and_board as (
      select r.place, r.total, p.pseudo, p.avatar_url as "avatarUrl",
        case when p.user_id is not null then public.billing_profile_cosmetics(p.user_id) end as cosmetics,
        coalesce(r.user_id = player, false) as mine
      from ranking r left join public.user_profiles p on p.user_id = r.user_id
      where r.place <= 10
    ), recent as (
      select c.request_id, c.created_at, c.user_id, c.amount
      from public.christmas_tree_contributions c
      order by c.created_at desc, c.user_id, c.request_id
      limit 10
    )
    select jsonb_build_object(
      'totalDonated', season.tree_donated_total,
      'contributorCount', (select count(*) from ranking),
      'myPlace', (select r.place from ranking r where r.user_id = player),
      'finalized', season.tree_ranked_at is not null,
      'ranking', coalesce((select jsonb_agg(to_jsonb(b) order by b.place) from podium_and_board b), '[]'::jsonb),
      'recentDonations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'createdAt', r.created_at,
          'amount', r.amount,
          'pseudo', p.pseudo,
          'avatarUrl', p.avatar_url,
          'cosmetics', case when p.user_id is not null then public.billing_profile_cosmetics(p.user_id) end
        ) order by r.created_at desc, r.user_id, r.request_id)
        from recent r left join public.user_profiles p on p.user_id = r.user_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

alter table public.christmas_tree_messages add column gif_url text;
alter table public.christmas_tree_messages drop constraint christmas_tree_messages_message_check;
alter table public.christmas_tree_messages add constraint christmas_tree_messages_content_check
  check (char_length(btrim(message)) between 1 and 500 and
    (gif_url is null or (char_length(gif_url) <= 1000 and
      gif_url ~ '^https://(media[0-9]*|i)[.]giphy[.]com/media/[A-Za-z0-9/_.-]+[.]gif([?][A-Za-z0-9_=&%.-]+)?$')));

create or replace function public.get_christmas_tree_chat() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  season public.christmas_event%rowtype;
  can_post boolean;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists(select 1 from public.christmas_tree_contributions where user_id = player) then
    raise exception 'CHRISTMAS_CHAT_DONORS_ONLY';
  end if;
  select * into season from public.christmas_event where singleton;
  if not found then raise exception 'CHRISTMAS_CLOSED'; end if;
  can_post := (statement_timestamp() at time zone 'Europe/Paris')::date >= season.starts_on
    and (statement_timestamp() at time zone 'Europe/Paris')::date < season.ends_on;

  return (
    with visible_messages as materialized (
      select m.id, m.user_id, m.message, m.gif_url, m.created_at
      from public.christmas_tree_messages m
      where m.user_id = player or not public.users_blocked(player, m.user_id)
      order by m.created_at desc, m.id desc limit 60
    ), recent_donors as (
      select d.user_id from public.christmas_tree_contributions d
      where not public.users_blocked(player, d.user_id)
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
      'participants', coalesce((select jsonb_agg(i.identity order by lower(i.pseudo), i.user_id) from identities i), '[]'::jsonb),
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

drop function public.send_christmas_tree_message(text, uuid);
create function public.send_christmas_tree_message(p_message text, p_request uuid, p_gif_url text default null)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  clean_message text := btrim(coalesce(p_message, ''));
  clean_gif text := nullif(btrim(coalesce(p_gif_url, '')), '');
  sent_at timestamptz;
  sent_id uuid;
  retry_seconds integer;
begin
  if not exists(select 1 from public.christmas_tree_contributions where user_id = player) then
    raise exception 'CHRISTMAS_CHAT_DONORS_ONLY';
  end if;
  if p_request is null or (clean_gif is null and
    (char_length(clean_message) not between 1 and 500 or clean_message ~ '^[[:space:]]*$')) then
    raise exception 'CHRISTMAS_CHAT_MESSAGE_INVALID';
  end if;
  if clean_gif is not null then
    if char_length(clean_gif) > 1000 or
      clean_gif !~ '^https://(media[0-9]*|i)[.]giphy[.]com/media/[A-Za-z0-9/_.-]+[.]gif([?][A-Za-z0-9_=&%.-]+)?$' then
      raise exception 'CHAT_GIF_INVALID';
    end if;
    clean_message := 'GIF';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(1128808789, pg_catalog.hashtext(player::text));
  select id into sent_id from public.christmas_tree_messages where user_id = player and request_id = p_request;
  if found then
    return public.get_christmas_tree_chat() || jsonb_build_object('sentId', sent_id);
  end if;

  sent_at := clock_timestamp();
  if not exists(select from public.christmas_event e where singleton
    and (sent_at at time zone 'Europe/Paris')::date >= e.starts_on
    and (sent_at at time zone 'Europe/Paris')::date < e.ends_on) then
    raise exception 'CHRISTMAS_CLOSED';
  end if;
  select ceil(greatest(
    coalesce(extract(epoch from max(created_at) + interval '3 seconds' - sent_at), 0),
    case when count(*) >= 10 then extract(epoch from min(created_at) + interval '60 seconds' - sent_at) else 0 end
  ))::integer into retry_seconds
  from (select created_at from public.christmas_tree_messages where user_id = player
    and created_at > sent_at - interval '60 seconds' order by created_at desc limit 10) recent;
  if retry_seconds > 0 then
    raise exception 'CHRISTMAS_CHAT_RATE_LIMITED' using detail = retry_seconds::text;
  end if;
  insert into public.christmas_tree_messages(user_id, request_id, message, gif_url, created_at)
    values (player, p_request, clean_message, clean_gif, sent_at) returning id into sent_id;
  return public.get_christmas_tree_chat() || jsonb_build_object('sentId', sent_id);
end;
$$;

revoke all on function public.send_christmas_tree_message(text, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.send_christmas_tree_message(text, uuid, text) to authenticated;

alter table public.user_reports drop constraint user_reports_context_type_check;
alter table public.user_reports drop constraint user_reports_context_reference_check;
alter table public.user_reports add constraint user_reports_context_type_check
  check(context_type in ('profile','auction_chat','wall_post','wall_reply','private_message','christmas_chat'));
alter table public.user_reports add constraint user_reports_context_reference_check
  check((context_type = 'profile') = (context_id is null));

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.report_user(uuid,text,text,uuid,text,boolean)'::regprocedure), chr(13), '');
  contexts text := $old$('profile','auction_chat','wall_post','wall_reply','private_message')$old$;
  branch text := $old$  elsif p_context_type='wall_post' then$old$;
begin
  if strpos(definition, contexts) = 0 or strpos(definition, branch) = 0 then
    raise exception 'Missing report_user context validation';
  end if;
  execute replace(replace(definition, contexts,
    $new$('profile','auction_chat','wall_post','wall_reply','private_message','christmas_chat')$new$), branch,
    $new$  elsif p_context_type='christmas_chat' then
    select jsonb_build_object('message',m.message,'gifUrl',m.gif_url)
      into content from public.christmas_tree_messages m
      where m.id=p_context_id and m.user_id=p_user_id
        and not public.users_blocked(player_id,p_user_id)
        and exists(select from public.christmas_tree_contributions where user_id=player_id);
    if not found then raise exception 'REPORT_INVALID' using errcode='P0001'; end if;
  elsif p_context_type='wall_post' then$new$);
end;
$patch$;

commit;

begin;

alter table public.christmas_tree_contributions add column created_at timestamptz not null default now();
alter table public.christmas_event
  add column tree_donated_total bigint not null default 0 check (tree_donated_total >= 0),
  add column tree_ranked_at timestamptz;

update public.christmas_event set tree_donated_total = greatest(
  tree_total, coalesce((select sum(amount) from public.christmas_tree_contributions), 0)
);

insert into public.player_title_catalog(id)
values ('christmas_tree_gold'), ('christmas_tree_silver'), ('christmas_tree_bronze')
on conflict do nothing;

create table public.christmas_tree_standings (
  place integer primary key check (place > 0),
  user_id uuid unique references auth.users(id) on delete set null,
  total bigint not null check (total > 0)
);
create table public.christmas_tree_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  request_id uuid not null,
  message text not null check (char_length(btrim(message)) between 1 and 350),
  created_at timestamptz not null default clock_timestamp(),
  unique(user_id, request_id)
);
create index christmas_tree_chat_recent on public.christmas_tree_messages(created_at desc, id desc);
create index christmas_tree_chat_user_recent on public.christmas_tree_messages(user_id, created_at desc);

alter table public.christmas_tree_standings enable row level security;
alter table public.christmas_tree_messages enable row level security;
revoke all on public.christmas_tree_standings, public.christmas_tree_messages
  from public, anon, authenticated, service_role;

-- For equal totals, the donor who reached that total first ranks higher.
create function public.rank_christmas_tree_donors()
returns table(place integer, user_id uuid, total bigint)
language sql stable set search_path = '' as $$
  select row_number() over (order by sum(c.amount) desc, max(c.created_at), c.user_id)::integer,
    c.user_id, sum(c.amount)
  from public.christmas_tree_contributions c
  join public.user_profiles p on p.user_id = c.user_id
  group by c.user_id;
$$;

create function public.finalize_christmas_tree() returns boolean
language plpgsql security definer set search_path = '' as $$
declare season public.christmas_event%rowtype;
begin
  select * into season from public.christmas_event where singleton for update;
  if not found or season.tree_ranked_at is not null
      or clock_timestamp() < (season.ends_on::timestamp at time zone 'Europe/Paris') then
    return false;
  end if;

  insert into public.christmas_tree_standings(place, user_id, total)
    select r.place, r.user_id, r.total from public.rank_christmas_tree_donors() r;

  insert into public.player_title_unlocks(user_id, title_id)
    select r.user_id, case r.place
      when 1 then 'christmas_tree_gold' when 2 then 'christmas_tree_silver' else 'christmas_tree_bronze' end
    from public.christmas_tree_standings r
    join public.user_profiles p on p.user_id = r.user_id
    where r.place <= 3
    on conflict do nothing;

  update public.christmas_event set tree_ranked_at = clock_timestamp() where singleton;
  return true;
end;
$$;

create function public.get_christmas_tree() returns jsonb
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
      select r.place, r.total, p.pseudo, coalesce(r.user_id = player, false) as mine
      from ranking r left join public.user_profiles p on p.user_id = r.user_id
      where r.place <= 10
    )
    select jsonb_build_object(
      'totalDonated', season.tree_donated_total,
      'contributorCount', (select count(*) from ranking),
      'myPlace', (select r.place from ranking r where r.user_id = player),
      'finalized', season.tree_ranked_at is not null,
      'ranking', coalesce((select jsonb_agg(to_jsonb(b) order by b.place) from podium_and_board b), '[]'::jsonb)
    )
  );
end;
$$;

create function public.get_christmas_tree_chat() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  season public.christmas_event%rowtype;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  if not exists(select 1 from public.christmas_tree_contributions c where c.user_id = player) then
    raise exception 'CHRISTMAS_CHAT_DONORS_ONLY';
  end if;
  select * into season from public.christmas_event where singleton;
  if not found then raise exception 'CHRISTMAS_CLOSED'; end if;
  return jsonb_build_object(
    'canWrite', (statement_timestamp() at time zone 'Europe/Paris')::date >= season.starts_on
      and (statement_timestamp() at time zone 'Europe/Paris')::date < season.ends_on,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'pseudo', m.pseudo, 'message', m.message,
        'createdAt', m.created_at, 'mine', m.user_id = player) order by m.created_at, m.id)
      from (
        select c.id, p.pseudo, c.message, c.created_at, c.user_id
        from public.christmas_tree_messages c join public.user_profiles p on p.user_id = c.user_id
        where c.user_id = player or not public.users_blocked(player, c.user_id)
        order by c.created_at desc, c.id desc limit 60
      ) m
    ), '[]'::jsonb)
  );
end;
$$;

create function public.send_christmas_tree_message(p_message text, p_request uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := public.christmas_player();
  clean_message text := btrim(coalesce(p_message, ''));
  sent_at timestamptz := clock_timestamp();
begin
  if not exists(select 1 from public.christmas_tree_contributions c where c.user_id = player) then
    raise exception 'CHRISTMAS_CHAT_DONORS_ONLY';
  end if;
  if p_request is null or char_length(clean_message) not between 1 and 350 or clean_message ~ '^[[:space:]]*$' then
    raise exception 'CHRISTMAS_CHAT_MESSAGE_INVALID';
  end if;
  if exists(select from public.christmas_tree_messages where user_id = player and request_id = p_request) then
    return public.get_christmas_tree_chat();
  end if;
  if not exists(
    select 1 from public.christmas_event e where singleton
    and (sent_at at time zone 'Europe/Paris')::date >= e.starts_on
    and (sent_at at time zone 'Europe/Paris')::date < e.ends_on
  ) then raise exception 'CHRISTMAS_CLOSED'; end if;
  if exists(select from public.christmas_tree_messages
      where user_id = player and created_at > sent_at - interval '3 seconds')
    or (select count(*) from public.christmas_tree_messages
      where user_id = player and created_at > sent_at - interval '1 minute') >= 10 then
    raise exception 'CHRISTMAS_CHAT_RATE_LIMITED';
  end if;
  insert into public.christmas_tree_messages(user_id, request_id, message, created_at)
    values (player, p_request, clean_message, sent_at);
  return public.get_christmas_tree_chat();
end;
$$;

revoke all on function public.rank_christmas_tree_donors(), public.finalize_christmas_tree(),
  public.get_christmas_tree(), public.get_christmas_tree_chat(), public.send_christmas_tree_message(text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.get_christmas_tree(), public.get_christmas_tree_chat(),
  public.send_christmas_tree_message(text, uuid) to authenticated;

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.christmas_event_action(text,integer,uuid)'::regprocedure), chr(13), '');
  previous text := $before$    donation := least(p_value, season.tree_goal - season.tree_total);
    if donation <= 0 then raise exception 'CHRISTMAS_TREE_FULL'; end if;
    perform public.debit_karas(player, donation);
    insert into public.christmas_tree_contributions(user_id, request_id, amount)
      values(player, p_request, donation);
    update public.christmas_event set tree_total = tree_total + donation where singleton;$before$;
  replacement text := $after$    if clock_timestamp() >= (season.ends_on::timestamp at time zone 'Europe/Paris') then
      raise exception 'CHRISTMAS_CLOSED';
    end if;
    donation := p_value;
    perform public.debit_karas(player, donation);
    insert into public.christmas_tree_contributions(user_id, request_id, amount, created_at)
      values(player, p_request, donation, clock_timestamp());
    update public.christmas_event set
      tree_total = least(tree_goal, tree_total::bigint + donation)::integer,
      tree_donated_total = tree_donated_total + donation
      where singleton;$after$;
begin
  if strpos(definition, previous) = 0 then raise exception 'Christmas donation patch missing'; end if;
  execute replace(definition, previous, replacement);
end $patch$;

select cron.schedule('finalize-christmas-tree', '* * * * *', 'select public.finalize_christmas_tree()');
notify pgrst, 'reload schema';
commit;

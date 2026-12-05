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
      limit 50
    ), recent_profiles as materialized (
      select p.user_id, p.pseudo, p.avatar_url, public.billing_profile_cosmetics(p.user_id) as cosmetics
      from (select distinct r.user_id from recent r) d
        join public.user_profiles p on p.user_id = d.user_id
    )
    select jsonb_build_object(
      'totalDonated', season.tree_donated_total,
      'contributorCount', (select count(*) from ranking),
      'myPlace', (select r.place from ranking r where r.user_id = player),
      'finalized', season.tree_ranked_at is not null,
      'ranking', coalesce((select jsonb_agg(to_jsonb(b) order by b.place) from podium_and_board b), '[]'::jsonb),
      'recentDonations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', r.request_id,
          'createdAt', r.created_at,
          'amount', r.amount,
          'pseudo', p.pseudo,
          'avatarUrl', p.avatar_url,
          'cosmetics', p.cosmetics
        ) order by r.created_at desc, r.user_id, r.request_id)
        from recent r left join recent_profiles p on p.user_id = r.user_id
      ), '[]'::jsonb)
    )
  );
end;
$$;

commit;

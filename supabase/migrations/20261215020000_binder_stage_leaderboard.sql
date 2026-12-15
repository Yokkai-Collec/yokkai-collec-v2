begin;
set local lock_timeout='3s';

-- Keep the original finish numbers, including gaps for hidden or deleted players.
create function public.get_binder_stage_leaderboard(p_binder_key text,p_stage integer,p_offset integer,p_limit integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  viewer uuid:=auth.uid();
  chosen text:=public.canonical_binder_key(p_binder_key);
  page_size integer:=greatest(1,least(coalesce(p_limit,10),50));
  page_start integer:=greatest(0,coalesce(p_offset,0));
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if not exists(select 1 from public.user_profiles where user_id=viewer)
    or exists(select 1 from public.account_deletion_log where user_id=viewer)
    then raise exception 'PROFILE_MISSING'; end if;
  if chosen is null or chosen !~ '^(series:[0-9a-f-]{36}|source:[0-9a-f]{64})$'
    or p_stage is null or p_stage not between 1 and 3 then raise exception 'INVALID_PRESTIGE'; end if;

  return (
    with finishes as (
      select b.user_id,
        case p_stage when 1 then b.prestige_rank when 2 then b.elite_rank else b.world_rank end as place,
        case p_stage when 1 then b.prestige_at when 2 then b.elite_at else b.mastered_at end as earned
      from public.binder_prestige b where b.binder_key=chosen
    ), visible as materialized (
      select f.place,f.earned,p.user_id,p.pseudo,p.avatar_url,p.user_id=viewer as mine,
        row_number() over(order by f.place)-1 as idx
      from finishes f
      join public.user_profiles p on p.user_id=f.user_id
      join auth.users u on u.id=p.user_id
      where f.place is not null and (p.is_public or p.user_id=viewer)
        and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
        and not exists(select 1 from public.account_deletion_log d where d.user_id=p.user_id)
    )
    select jsonb_build_object(
      'total',count(*),'myRank',max(place) filter(where mine),'myIndex',max(idx) filter(where mine),
      'items',coalesce(jsonb_agg(jsonb_build_object(
        'playerId',user_id,'rank',place,'at',earned,'name',pseudo,'avatar',avatar_url,'mine',mine,
        'profileStyle',public.billing_profile_cosmetics(user_id)
      ) order by place) filter(where idx>=page_start and idx<page_start::bigint+page_size),'[]'::jsonb)
    ) from visible
  );
end $$;
revoke all on function public.get_binder_stage_leaderboard(text,integer,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.get_binder_stage_leaderboard(text,integer,integer,integer) to authenticated;
commit;

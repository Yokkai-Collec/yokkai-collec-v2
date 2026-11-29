begin;
set local lock_timeout = '3s';

-- Catalogue metadata is shared by every copy, including copies on both sides.
-- Keep the original RPC available during rolling deployments.
create function public.get_trade_context_compact(p_friend_id uuid)
returns json
language plpgsql stable security definer
set search_path = ''
as $function$
declare
  player_id uuid := auth.uid();
  context json;
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode = 'P0001'; end if;
  if public.friendship_state(player_id, p_friend_id) is distinct from 'accepted' then
    raise exception 'FRIENDS_ONLY' using errcode = 'P0001';
  end if;

  with eligible as materialized (
    select uc.id, uc.user_id, uc.card_id, uc.date_obtention, uc.custom_image_url, uc.folder_id,
           uc.is_shiny::integer + 2 * uc.is_evolved::integer + 4 * uc.is_first_owner::integer as flags
    from public.user_cards uc
    where uc.user_id in (player_id, p_friend_id)
      and not uc.is_locked
      and not exists (
        select from public.auctions a where a.card_instance_id = uc.id and a.status = 'active'
      )
  ), owned as materialized (
    select uc.card_id, uc.is_shiny, uc.is_evolved, count(*) as copies
    from public.user_cards uc
    where uc.user_id = player_id
    group by uc.card_id, uc.is_shiny, uc.is_evolved
  ), catalogue as materialized (
    select c.id as card_id, c.nom, c.categorie, c.franchise, c.rarete_base, c.image_url,
           row_number() over (order by c.id) - 1 as position
    from (select card_id from eligible union select card_id from owned) available
    join public.cards c on c.id = available.card_id
  ), lots as (
    select coalesce(json_agg(copy) filter (where user_id = player_id), '[]') as own,
           coalesce(json_agg(copy) filter (where user_id = p_friend_id), '[]') as friend
    from (
      select e.user_id, json_build_array(e.id, c.position, e.flags, e.date_obtention, e.custom_image_url, e.folder_id) as copy
      from eligible e join catalogue c using (card_id)
    ) instances
  )
  select json_build_object(
    'friend', json_build_object('id', p_friend_id, 'pseudo',
      (select pseudo from public.user_profiles where user_id = p_friend_id)),
    'balance', (select karas_balance from public.user_profiles where user_id = player_id),
    'own', lots.own,
    'other', lots.friend,
    'catalogue', (
      select coalesce(json_agg(json_build_array(
        card_id, nom, categorie, franchise, rarete_base, image_url) order by position), '[]')
      from catalogue
    ),
    'owned', (
      select coalesce(json_agg(json_build_array(c.position,
        o.is_shiny::integer + 2 * o.is_evolved::integer, o.copies)), '[]')
      from owned o join catalogue c using (card_id)
    )
  ) into context
  from lots;
  return context;
end;
$function$;

revoke all on function public.get_trade_context_compact(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_trade_context_compact(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

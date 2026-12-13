begin;

-- One lookup per open card. Never expose who owns a locked or unavailable copy.
create function public.market_request_card_status(
  p_card_id uuid, p_rarity text, p_shiny boolean, p_evolved boolean
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  player uuid := auth.uid();
  variant public.card_rarity := p_rarity::public.card_rarity;
  own_price integer;
  best jsonb;
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;

  select r.price into own_price from public.market_requests r
    where r.buyer_id=player and r.status='open' and r.expires_at>now()
      and (r.card_id,r.rarity,r.is_shiny,r.is_evolved)=(p_card_id,variant,p_shiny,p_evolved);

  -- The top two suffice because a buyer can only have one open request per edition.
  if exists(select 1 from public.user_cards u
    where u.user_id=player and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(p_card_id,variant,p_shiny,p_evolved)
      and public.market_request_copy_eligible(u)) then
    select item into best from jsonb_array_elements(public.browse_market_requests(
      p_options=>'{}'::jsonb,p_card_id=>p_card_id,p_rarity=>p_rarity,
      p_owned=>true,p_shiny=>p_shiny,p_evolved=>p_evolved,p_limit=>2
    )->'items') item where not (item->>'mine')::boolean limit 1;
  end if;

  return jsonb_build_object(
    'eligible',public.market_request_has_seller(player,p_card_id,variant,p_shiny,p_evolved),
    'requestedPrice',own_price,'best',best
  );
end $$;
revoke all on function public.market_request_card_status(uuid,text,boolean,boolean) from public,anon,authenticated,service_role;
grant execute on function public.market_request_card_status(uuid,text,boolean,boolean) to authenticated;
notify pgrst,'reload schema';
commit;

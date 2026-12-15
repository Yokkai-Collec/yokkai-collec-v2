create function public.get_market_request_receipt(p_sale_id uuid)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name', a.card_snapshot->>'name',
    'rarity', a.card_snapshot->>'rarity',
    'amount', a.current_price,
    'seller', seller.pseudo,
    'buyer', buyer.pseudo,
    'soldAt', a.ends_at
  )
  from public.auctions a
  left join public.user_profiles seller on seller.user_id = a.seller_id
  left join public.user_profiles buyer on buyer.user_id = a.buyer_id
  where a.id = p_sale_id
    and a.status = 'sold'
    and a.buy_request_id is not null
    and auth.uid() in (a.buyer_id, a.seller_id);
$$;

revoke all on function public.get_market_request_receipt(uuid) from public, anon;
grant execute on function public.get_market_request_receipt(uuid) to authenticated;
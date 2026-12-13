begin;
set local lock_timeout='5s';

-- Keep the bell and the push summary on the same live offers. Only the
-- highest four are joined to artwork, even for a full binder.
create or replace function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
  select case
    when p_notification.type='market_request_open' then (
      with offers as (
        select r.id,r.card_id,r.rarity,r.is_shiny,r.is_evolved,r.price,count(*) over() as total
        from public.market_request_alert_items i join public.market_requests r on r.id=i.request_id
        where i.notice_id=p_notification.id and r.status='open' and r.expires_at>now()
          and not public.users_blocked(p_notification.user_id,r.buyer_id)
          and exists(select 1 from public.user_cards u where u.user_id=p_notification.user_id
            and (u.card_id,u.rarity,u.is_shiny,u.is_evolved)=(r.card_id,r.rarity,r.is_shiny,r.is_evolved)
            and public.market_request_copy_eligible(u))
        order by r.price desc,r.id limit 4
      )
      select jsonb_build_object(
        'requestCount',coalesce(max(o.total),0),
        'cardName',(array_agg(c.nom order by o.price desc,o.id))[1],
        'karaAmount',max(o.price),
        'requestCards',coalesce(jsonb_agg(jsonb_build_object(
          'name',c.nom,'image',c.image_url,'rarity',o.rarity,'shiny',o.is_shiny,'isEvolved',o.is_evolved
        ) order by o.price desc,o.id),'[]'::jsonb)
      ) from offers o join public.cards c on c.id=o.card_id
    )
    when p_notification.type in ('market_request_locked','market_request_unavailable') then (
      select jsonb_build_object(
        'cardName',min(c.nom),'karaAmount',sum(r.price),
        'refundCards',jsonb_agg(jsonb_build_object('name',c.nom,'amount',r.price) order by r.closed_at,r.id)
      ) from public.market_requests r join public.cards c on c.id=r.card_id
      where r.refund_notice_id=p_notification.id and r.buyer_id=p_notification.user_id and r.status='cancelled'
    )
    else '{}'::jsonb end
$$;

commit;

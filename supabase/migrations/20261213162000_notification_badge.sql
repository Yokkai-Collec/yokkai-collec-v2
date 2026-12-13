begin;
set local lock_timeout='2s';

-- Both projections use exactly the same authorization and 30-item window.
-- No RPC access to raw rows. The caller derives player_id from auth.uid().
create function public.visible_notification_rows(player_id uuid,safe_limit integer)
returns setof public.notifications language sql stable set search_path='' as $$
  select * from public.notifications where user_id=player_id and type<>'mission_completed'
      and (type<>'private_message_received' or public.private_messaging_allowed(player_id,actor_user_id))
      and (type<>'wall_reply_received' or exists(
        select 1 from public.wall_post_replies child join public.wall_post_replies parent on parent.id=child.parent_reply_id
        where child.id=reference_id and parent.user_id=player_id and child.user_id=actor_user_id
          and public.wall_reply_author_visible(child.user_id) and public.wall_reply_author_visible(parent.user_id)
          and public.wall_post_interaction_allowed(player_id,child.post_id)
          and public.wall_post_interaction_allowed(child.user_id,child.post_id)))
      and (type<>'wall_post_reply' or (
        public.wall_actor_visible(player_id) and public.wall_reply_author_visible(actor_user_id)
        and exists(select 1 from public.profile_wall_posts w where w.id=reference_id and w.user_id=player_id)
        and exists(select 1 from public.wall_post_replies r where r.post_id=reference_id and r.user_id=actor_user_id)
        and public.wall_post_interaction_allowed(actor_user_id,reference_id)
      ))
      and not public.users_blocked(player_id,public.interaction_notification_actor(notifications)) and public.wall_mention_notification_context(notifications) is not null
      order by created_at desc limit safe_limit;
$$;
revoke all on function public.visible_notification_rows(uuid,integer) from public,anon,authenticated,service_role;

create or replace function public.list_notifications(p_limit integer default 30)
returns jsonb language plpgsql stable security definer set search_path='' as $$

declare player_id uuid:=auth.uid(); safe_limit integer:=least(greatest(coalesce(p_limit,30),1),50);
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  return (select coalesce(jsonb_agg((jsonb_build_object(
      'id',n.id,'type',n.type,'referenceId',coalesce(n.reference_id::text,n.achievement_id),'readAt',n.read_at,
      'createdAt',n.created_at,'referralPackCards',(select r.lr_cards from public.referral_event_rewards r where r.id=n.reference_id and r.user_id=n.user_id),'referralReward',(select r.karas from public.referral_event_rewards r where r.id=n.reference_id and r.user_id=n.user_id),'cardName',coalesce(c.nom,a.card_snapshot->>'name'),'achievementName',achievement.titre,
      'actorPseudo',coalesce(mention_actor.pseudo,friend_sender.pseudo,trade_actor.pseudo,case when n.type in ('auction_chat_mention','friend_request','trade_offer_received','trade_counter_offer_received','trade_offer_accepted','trade_offer_declined','trade_offer_cancelled') then 'Deleted player' end)
    ) || public.market_request_notification_details(n) || public.progress_notification_details(n) || public.wall_mention_notification_context(n) || case when n.type='wall_reply_received' then (select jsonb_build_object('postOwnerId',w.user_id,'postId',w.id,'replyId',r.id) from public.wall_post_replies r join public.profile_wall_posts w on w.id=r.post_id where r.id=n.reference_id) else '{}'::jsonb end || case when n.type='auction_sold' then jsonb_build_object('karaAmount',a.current_price-a.request_seller_fee) else '{}'::jsonb end)
      order by n.created_at desc),'[]'::jsonb)
    from public.visible_notification_rows(player_id,safe_limit) n
    left join public.auctions a on n.type in ('wishlist_card_on_auction','black_market_card_open','outbid','auction_won','auction_sold','auction_chat_mention','mystery_auction_started','mystery_auction_result') and a.id=n.reference_id
    left join public.user_cards uc on uc.id=a.card_instance_id
    left join public.cards c on c.id=uc.card_id
    left join public.user_profiles mention_actor on mention_actor.user_id=n.actor_user_id
    left join public.friendships f on n.type='friend_request' and f.id=n.reference_id
    left join public.user_profiles friend_sender on friend_sender.user_id=f.user_id
    left join public.trade_offers trade on n.type in ('trade_offer_received','trade_counter_offer_received','trade_offer_accepted','trade_offer_declined','trade_offer_cancelled') and trade.id=n.reference_id
    left join public.user_profiles trade_actor on trade_actor.user_id=case
      when n.type in ('trade_offer_received','trade_counter_offer_received','trade_offer_cancelled') then trade.from_user
      when n.type in ('trade_offer_accepted','trade_offer_declined') then trade.to_user
    end
    left join public.achievements achievement on achievement.id=n.achievement_id);
end;
$$;

-- Do not compute sale opportunities, cosmetics or wall details for a closed
-- panel. Refund dialogs and inventory invalidation still need immediate data.
create function public.get_notification_badge() returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare player uuid:=auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.refresh_notification_achievements(player);
  return (
    select jsonb_build_object(
      'unread',count(*) filter(where n.read_at is null),
      'progressUnread',(select count(*) from public.notifications where user_id=player
        and read_at is null and type in ('mission_completed','catalogue_achievement_completed','achievement_completed')),
      'items',coalesce(jsonb_agg(jsonb_build_object(
          'id',n.id,'type',n.type,'referenceId',n.reference_id,'createdAt',n.created_at,'readAt',n.read_at,
          'actorPseudo',null,'achievementName',null,'cardName',null)
          || public.market_request_notification_details(n) order by n.created_at desc)
        filter(where n.type in ('market_request_locked','market_request_unavailable','market_request_obtained')), '[]'::jsonb),
      'changes',coalesce(jsonb_agg(jsonb_build_object('id',n.id,'type',n.type,'createdAt',n.created_at,'referenceId',n.reference_id))
        filter(where n.type in ('auction_won','auction_sold','trade_offer_accepted','outbid',
          'market_request_locked','market_request_unavailable','market_request_obtained')), '[]'::jsonb)
    ) from public.visible_notification_rows(player,30) n
  );
end;
$$;
revoke all on function public.get_notification_badge() from public,anon,authenticated,service_role;
grant execute on function public.get_notification_badge() to authenticated;
commit;

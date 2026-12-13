begin;
set local lock_timeout='2s';
-- Popularity is needed before LIMIT only for the two interest-based sorts.
CREATE OR REPLACE FUNCTION public.browse_auctions_page(p_limit integer DEFAULT 100, p_query text DEFAULT ''::text, p_rarity text DEFAULT ''::text, p_category text DEFAULT ''::text, p_sort text DEFAULT 'end'::text, p_section text DEFAULT 'active'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player_id uuid:=auth.uid();
begin
  if player_id is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if p_limit is null or p_limit<1 or p_limit>1000 then raise exception 'INVALID_PAGE_SIZE' using errcode='P0001'; end if;
  if p_sort is null or p_sort not in ('end','asc','desc','popular','interest') or p_section is null or p_section not in ('active','mine','won','sold','all','sales','unsold') then
    raise exception 'INVALID_MARKET_FILTER' using errcode='P0001';
  end if;
  return (with player_bids as materialized (
    select distinct b.auction_id from public.bids b where b.bidder_id=player_id
  ), relevant as materialized (
    -- An old losing bid is absent from every section and every counter.
    select a.*,pb.auction_id is not null has_bid from public.auctions a
    left join player_bids pb on pb.auction_id=a.id
    where not a.is_mystery and not a.is_black_market
      and (a.status='active' or a.seller_id=player_id or (a.status='sold' and a.buyer_id=player_id))
  ), candidates as materialized (
    select a.*,c.id card_id,c.nom,c.franchise,c.categorie,c.rarete_base,c.image_url,uc.is_shiny,uc.is_evolved,uc.christmas_effect_disabled,
      p.pseudo,p.avatar_url,
      coalesce(c.nom,a.card_snapshot->>'name') search_name,
      case when c.id is not null then c.franchise
        when a.card_snapshot->'liveFranchise'='true'::jsonb then a.card_snapshot->>'anime'
        else snapshot_card.franchise end search_anime,
      coalesce(c.categorie,a.card_snapshot->>'category') category,
      coalesce(c.rarete_base::text,a.card_snapshot->>'rarity') rarity,
      greatest(0,ceil(extract(epoch from a.ends_at-statement_timestamp()))) end_key
    from relevant a
    left join public.user_cards uc on uc.id=a.card_instance_id
    left join public.cards c on c.id=uc.card_id
    left join public.cards snapshot_card on c.id is null and snapshot_card.id=(a.card_snapshot->>'id')::uuid
    left join public.user_profiles p on p.user_id=a.seller_id
    where c.id is not null or a.card_snapshot is not null
  ), section_rows as (
    select a.*,case when p_sort in ('popular','interest') then (select count(*) from (
        select b.bidder_id user_id from public.bids b where b.auction_id=a.id
        union
        select w.user_id from public.auction_watchers w where w.auction_id=a.id
      ) interested where interested.user_id is not null and interested.user_id<>a.seller_id) end popularity
    from candidates a where case p_section
      when 'active' then a.status='active'
      when 'mine' then a.status='active' and (a.seller_id=player_id or a.has_bid)
      when 'won' then a.status='sold' and a.buyer_id=player_id
      when 'sold' then a.status<>'active' and a.seller_id=player_id
      when 'all' then (a.status='active' and (a.seller_id=player_id or a.has_bid))
        or (a.status='sold' and a.buyer_id=player_id) or (a.status<>'active' and a.seller_id=player_id)
      when 'sales' then a.status='sold' and a.seller_id=player_id
      when 'unsold' then a.status not in ('active','sold') and a.seller_id=player_id end
  ), terms as (
    -- Match cardSearchTerms: punctuation becomes whitespace, no accent folding,
    -- and every term is a literal substring in either the name or franchise.
    select term from regexp_split_to_table(lower(translate(coalesce(p_query,''),',%()','    ')),
      U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+') term where term<>''
  ), limited as materialized (
    select a.*,(p_sort<>'interest' and exists(select 1 from public.auction_watchers w where w.auction_id=a.id and w.user_id=player_id)) watched_first,case p_sort when 'asc' then a.current_price when 'desc' then -a.current_price when 'popular' then -a.popularity when 'interest' then -a.popularity
        else case when a.status='active' and a.end_key>0 then a.end_key else 1e12 end end sort_key,
      case when p_sort in ('popular','interest') then a.end_key when p_sort in ('asc','desc') or (a.status='active' and a.end_key>0) then 0
        else -extract(epoch from a.ends_at) end tie_key
    from section_rows a
    where (coalesce(p_rarity,'')='' or a.rarity=any(public.card_filter_values(upper(p_rarity))))
      and (coalesce(p_category,'')='' or a.category=p_category)
      and not exists(select 1 from terms t where strpos(lower(coalesce(a.search_name,'')),t.term)=0 and strpos(lower(coalesce(a.search_anime,'')),t.term)=0)
    order by watched_first desc,sort_key,tie_key,a.id limit p_limit+1
  ), page as materialized (select * from limited order by watched_first desc,sort_key,tie_key,id limit p_limit),
     page_variants as materialized (
       select distinct coalesce(card_id,(card_snapshot->>'id')::uuid) card_id,
         coalesce(is_shiny,(card_snapshot->>'shiny')::boolean,false) is_shiny,
         coalesce(is_evolved,(card_snapshot->>'isEvolved')::boolean,false) is_evolved
       from page
     ), owned_variants as materialized (
       select uc.card_id,uc.is_shiny,uc.is_evolved,count(*) copies
       from page_variants v join public.user_cards uc
         on uc.user_id=player_id and uc.card_id=v.card_id
         and uc.is_shiny=v.is_shiny and uc.is_evolved=v.is_evolved
       group by uc.card_id,uc.is_shiny,uc.is_evolved
     )
  select jsonb_build_object(
    'items',coalesce((select jsonb_agg(jsonb_build_object(
      'id',a.id,'isMystery',a.is_mystery,'card',case when a.is_mystery then a.card_snapshot when a.card_id is not null then jsonb_build_object(
        'id',a.card_id,'name',a.nom,'category',a.categorie,'liveFranchise',true,'anime',a.franchise,
        'rarity',a.rarete_base,'image',a.image_url,'catalogueImage',a.image_url,'shiny',a.is_shiny,'cosmetics',coalesce(a.cosmetic_loadout,'{}'::jsonb),'isEvolved',a.is_evolved,'christmasEffectDisabled',a.christmas_effect_disabled,'firstLrCopy',
        case when a.rarete_base='LR' then public.auction_first_lr_copy_source(a.card_instance_id) end) else a.card_snapshot||jsonb_build_object('anime',a.search_anime,'liveFranchise',true) end,
      'amount',a.current_price,'endsAt',a.ends_at,'status',a.status,'seller',coalesce(a.pseudo,'Deleted player'),'sellerId',a.seller_id,
      'sellerAvatarUrl',a.avatar_url,'buyerId',a.buyer_id,'ownedCount',coalesce(owned.copies,0),
      'buyer',case when a.status='sold' and player_id in (a.seller_id,a.buyer_id) then (select bp.pseudo from public.user_profiles bp where bp.user_id=a.buyer_id) end,'hasBid',a.has_bid,'popularity',coalesce(a.popularity,(select count(*) from (
        select b.bidder_id user_id from public.bids b where b.auction_id=a.id
        union
        select w.user_id from public.auction_watchers w where w.auction_id=a.id
      ) interested where interested.user_id is not null and interested.user_id<>a.seller_id)),
      'bids',(select count(*) from public.bids b where b.auction_id=a.id),
      'watched',exists(select 1 from public.auction_watchers w where w.auction_id=a.id and w.user_id=player_id)
    ) order by a.watched_first desc,a.sort_key,a.tie_key,a.id) from page a left join owned_variants owned
       on owned.card_id=coalesce(a.card_id,(a.card_snapshot->>'id')::uuid)
       and owned.is_shiny=coalesce(a.is_shiny,(a.card_snapshot->>'shiny')::boolean,false)
       and owned.is_evolved=coalesce(a.is_evolved,(a.card_snapshot->>'isEvolved')::boolean,false)
     ),'[]'::jsonb),
    'hasMore',(select count(*)>p_limit from limited),
    'categories',coalesce((select jsonb_agg(category order by category) from (select distinct category from section_rows where category is not null) categories),'[]'::jsonb),
    'counts',(select jsonb_build_object('active',count(*) filter(where status='active'),
      'mine',count(*) filter(where status='active' and (seller_id=player_id or has_bid)),
      'won',count(*) filter(where status='sold' and buyer_id=player_id),
      'sold',count(*) filter(where status<>'active' and seller_id=player_id),
      'activeSales',count(*) filter(where status='active' and seller_id=player_id),
      'all',count(*) filter(where (status='active' and (seller_id=player_id or has_bid))
        or (status='sold' and buyer_id=player_id) or (status<>'active' and seller_id=player_id)),
      'sales',count(*) filter(where status='sold' and seller_id=player_id),
      'unsold',count(*) filter(where status not in ('active','sold') and seller_id=player_id),
      'salesKaras',coalesce(sum(current_price) filter(where status='sold' and seller_id=player_id),0)) from candidates)
  ));
end; $function$
;

-- The first qualifying regular pack is enough, even for frequent players.
CREATE OR REPLACE FUNCTION public.referral_event_candidates(p_event uuid)
 RETURNS TABLE(referrer_id uuid, referred_id uuid, pseudo text, valid_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select r.referrer_id,r.referred_id,p.pseudo,
 case when r.rewarded_at is not null and r.verified_at is not null and activity.opened_at is not null then
 greatest(r.rewarded_at,r.verified_at,activity.opened_at) end
 from public.referral_events e
 join public.referrals r on r.created_at>=e.starts_at and r.created_at<e.ends_at
 join auth.users u on u.id=r.referred_id and (to_jsonb(u)->>'created_at')::timestamptz>=e.starts_at and (to_jsonb(u)->>'created_at')::timestamptz<e.ends_at
 join public.user_profiles p on p.user_id=u.id
 join auth.users parent on parent.id=r.referrer_id
 left join lateral (
  select min(opened_at) opened_at from (
   (select o.opened_at from public.regular_pack_openings o
    where o.opened_by=u.id and o.opened_at>=(to_jsonb(u)->>'created_at')::timestamptz+interval '24 hours'
    order by o.opened_at limit 1)
   union all
   select d.claimed_at from public.decision_packs d where d.user_id=u.id
    and not exists(select 1 from public.referral_event_rewards automatic where automatic.decision_pack_id=d.id)
    and d.status='claimed' and d.claimed_at>=(to_jsonb(u)->>'created_at')::timestamptz+interval '24 hours'
  ) openings
 ) activity on true
 where e.id=p_event and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
 and coalesce((to_jsonb(parent)->>'banned_until')::timestamptz,'-infinity')<=now()
 and (to_jsonb(u)->>'deleted_at') is null and (to_jsonb(parent)->>'deleted_at') is null
 and not exists(select 1 from public.account_deletion_log l where l.user_id in(u.id,parent.id))
 and not exists(select 1 from public.anticheat_referral_enforcements a where a.referral_id=r.id)
 and (activity.opened_at is null or activity.opened_at<=now())
$function$
;
CREATE OR REPLACE FUNCTION public.get_referral_event()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare player uuid:=auth.uid(); event_row public.referral_events%rowtype; player_count integer; reward_pack record;
 event_board jsonb; pending_names jsonb;
begin
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 perform public.assert_player_not_banned();
 if not (select enabled from public.event_runtime_config where singleton) then return null; end if;
 select * into event_row from public.referral_events order by
 case when now()>=starts_at and now()<ends_at+interval '24 hours' then 0 when starts_at>now() then 1 else 2 end,
 case when starts_at>now() then starts_at end asc,starts_at desc limit 1;
 if not found then return null; end if;
 -- Same qualification window as referral_event_qualified. Materialize
 -- once for progress, pending names and the ranked public projection.
 with candidates as materialized (
   select c.*,event_row.ends_at+case when (to_jsonb(u)->>'created_at')::timestamptz>=event_row.ends_at-interval '24 hours'
     then interval '24 hours' else interval '0 hours' end cutoff
   from public.referral_event_candidates(event_row.id) c join auth.users u on u.id=c.referred_id
 ), qualified as materialized (
   select * from candidates where valid_at<=now() and valid_at<=cutoff
 ), counts as materialized (
  select p.user_id,p.pseudo,p.avatar_url,p.is_public,count(*) valid_count
  from qualified q
  join public.user_profiles p on p.user_id=q.referrer_id
  group by p.user_id,p.pseudo,p.avatar_url,p.is_public
 ), ranked as materialized (
  select *,rank() over(order by valid_count desc) position from counts where is_public
 ), visible as (
  select * from ranked where not public.users_blocked(auth.uid(),user_id)
  order by valid_count desc,lower(pseudo),user_id limit 20
 )

 select (select count(*) from qualified where referrer_id=player),
   (select coalesce(jsonb_agg(c.pseudo order by c.pseudo),'[]') from candidates c
     where c.referrer_id=player and now()<c.cutoff
       and not exists(select from qualified q where q.referred_id=c.referred_id)),
   jsonb_build_object(
  'entries',coalesce((select jsonb_agg(jsonb_build_object(
   'userId',user_id,'pseudo',pseudo,'avatarUrl',avatar_url,'cosmetics',public.billing_profile_cosmetics(user_id),
   'position',position,'validCount',valid_count,'mine',user_id=auth.uid()
  ) order by valid_count desc,lower(pseudo),user_id) from visible),'[]'::jsonb),
  'mine',(select jsonb_build_object('position',(select position from ranked where user_id=p.user_id),
   'validCount',coalesce((select valid_count from counts where user_id=p.user_id),0),'isPublic',p.is_public)
   from public.user_profiles p where p.user_id=auth.uid())
 )
 into player_count,pending_names,event_board;

 -- Unclaimed rewards remain available when the next monthly edition starts.
 select p.id, p.status, p.kept_choice_id, r.cards into reward_pack
 from public.referral_event_rewards r
 left join public.decision_packs p on p.id = r.decision_pack_id and p.user_id = r.user_id
 where r.user_id = player and r.lr_cards > 0
   and (p.status = 'referral_pending' or r.event_id = event_row.id)
 order by (p.status = 'referral_pending') desc nulls last, r.awarded_at, r.id
 limit 1;
 return jsonb_build_object('id',event_row.id,'startsAt',event_row.starts_at,'endsAt',event_row.ends_at,
 'serverNow',now(),'validCount',player_count,
 'tiers',(select coalesce(jsonb_agg(jsonb_build_object('threshold',t.threshold,'karas',t.karas,
  'lrCards',t.lr_cards,'badge',t.recruiter_badge,'awarded',r.id is not null) order by t.threshold),'[]')
  from public.referral_event_tiers t left join public.referral_event_rewards r
   on r.event_id=t.event_id and r.threshold=t.threshold and r.user_id=player where t.event_id=event_row.id),
 'rewardCards',coalesce(reward_pack.cards,'[]'::jsonb),
 'rewardChoices',case when reward_pack.status = 'referral_pending' then public.decision_pack_cards(reward_pack.id) else '[]'::jsonb end,
 'rewardChoiceClaimed',reward_pack.kept_choice_id is not null,
 'leaderboard',event_board,'pending',pending_names);
end;
$function$;

CREATE OR REPLACE FUNCTION public.visible_notification_rows(player_id uuid, safe_limit integer)
 RETURNS SETOF public.notifications
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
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
      -- Avoid two function calls per non-social row. Unknown types still
      -- go through the full actor resolver and every mention is checked.
      and case when type in ('auction_won','auction_sold','outbid','market_request_locked',
        'market_request_unavailable','market_request_obtained','market_request_open',
        'achievement_completed','catalogue_achievement_completed') then true
        else not public.users_blocked(player_id,public.interaction_notification_actor(notifications)) end
      and case when type in ('wall_post_mention','wall_reply_mention')
        then public.wall_mention_notification_context(notifications) is not null else true end
      order by created_at desc limit safe_limit;
$function$
;
commit;

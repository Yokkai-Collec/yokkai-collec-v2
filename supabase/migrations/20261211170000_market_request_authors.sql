begin;
set local lock_timeout = '3s';

-- Reuse the public social identity projection and its server-side Pro entitlement.
create or replace function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare player uuid:=auth.uid(); result jsonb;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 select coalesce(jsonb_agg(item order by price desc,created_at,id),'[]'::jsonb) into result from (
 select r.price,r.created_at,r.id,jsonb_build_object('id',r.id,'buyerId',r.buyer_id,'buyer',jsonb_build_object('pseudo',p.pseudo,'avatarUrl',p.avatar_url,'profileStyle',public.billing_profile_cosmetics(r.buyer_id)),'price',r.price,'net',r.price,
   'status',case when r.status='open' and r.expires_at<=clock_timestamp() then 'expired' else r.status end,'refundPending',r.status='open' and r.expires_at<=clock_timestamp(),
   'expiresAt',r.expires_at,'createdAt',r.created_at,'mine',r.buyer_id=player,
   'saleId',(select id from public.auctions where buy_request_id=r.id),
   'card',jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,'rarity',r.rarity,'image',c.image_url,'shiny',r.is_shiny,'isEvolved',r.is_evolved),
   'copies',(select coalesce(jsonb_agg(jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention) order by uc.date_obtention,uc.id),'[]'::jsonb) from public.user_cards uc
     where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc))
 ) item
 from public.market_requests r join public.cards c on c.id=r.card_id join public.user_profiles p on p.user_id=r.buyer_id
 where (not p_mine or r.buyer_id=player) and (p_mine or (r.status='open' and r.expires_at>clock_timestamp()))
   and (p_card_id is null or c.id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
   and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved) and (p_rarity is null or r.rarity::text=p_rarity)
   and (not p_owned or exists(select 1 from public.user_cards uc where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc)))
 order by r.price desc,r.created_at,r.id limit least(100,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 ) page;
 return jsonb_build_object('items',result,'notificationsEnabled',coalesce((select enabled from public.market_request_preferences where user_id=player),false));
end $$;
notify pgrst,'reload schema';
commit;

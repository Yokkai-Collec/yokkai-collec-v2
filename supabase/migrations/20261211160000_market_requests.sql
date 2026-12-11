begin;
set local lock_timeout='5s';

create table public.market_request_config (
 singleton boolean primary key default true check(singleton),
 lifetime interval not null default interval '7 days' check(lifetime>interval '0 seconds')
);
insert into public.market_request_config default values;
create table public.market_requests (
 id uuid primary key default gen_random_uuid(),
 buyer_id uuid references auth.users(id) on delete set null,
 card_id uuid not null references public.cards(id),
 rarity public.card_rarity not null,
 is_shiny boolean not null default false,
 is_evolved boolean not null default false,
 price integer not null check(price>=10),
 status text not null default 'open' check(status in('open','filled','cancelled','expired')),
 client_key uuid not null,
 created_at timestamptz not null default clock_timestamp(),
 expires_at timestamptz not null,
 closed_at timestamptz,
 unique(buyer_id,client_key)
);
create unique index market_requests_one_open on public.market_requests(buyer_id,card_id,rarity,is_shiny,is_evolved) where status='open';
create index market_requests_best on public.market_requests(card_id,price desc,created_at,id) where status='open';
create index market_requests_expiry on public.market_requests(expires_at,id) where status='open';
-- Completed buy orders share the existing sale history, provenance and anti-cheat pipeline.
alter table public.auctions add column buy_request_id uuid unique references public.market_requests(id);
drop trigger auctions_notify_wishlists on public.auctions;
create trigger auctions_notify_wishlists after insert on public.auctions
 for each row when (not new.is_black_market and new.buy_request_id is null) execute function public.notify_wishlist_auction();
create table public.market_request_preferences (
 user_id uuid primary key references auth.users(id) on delete cascade,
 enabled boolean not null default false
);
create table public.market_request_notification_limits (
 user_id uuid not null references auth.users(id) on delete cascade,
 card_id uuid not null references public.cards(id) on delete cascade,
 notified_at timestamptz not null,
 primary key(user_id,card_id)
);
alter table public.market_request_config enable row level security;
alter table public.market_requests enable row level security;
alter table public.market_request_preferences enable row level security;
alter table public.market_request_notification_limits enable row level security;
revoke all on public.market_request_config,public.market_requests,public.market_request_preferences,public.market_request_notification_limits from public,anon,authenticated,service_role;
create trigger economic_maintenance before insert or update or delete or truncate on public.market_requests
 for each statement execute function public.guard_economic_maintenance();
create trigger account_deletion_write_guard before insert or update or delete on public.market_requests
 for each statement execute function public.guard_deleted_account();
create trigger account_deletion_reference_guard before insert or update on public.market_requests
 for each row execute function public.guard_deleted_account();

create function public.lock_market_request_accounts(p_users uuid[]) returns void
language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:'||u::text,0))
   from (select distinct unnest(p_users) u order by u) accounts;
 if exists(select 1 from public.account_deletion_log where user_id=any(p_users)) then raise exception 'ACCOUNT_DELETED'; end if;
end $$;
revoke all on function public.lock_market_request_accounts(uuid[]) from public,anon,authenticated,service_role;

create function public.market_request_copy_eligible(p_copy public.user_cards)
returns boolean language sql stable set search_path='' as $$
 select not p_copy.is_locked
 and not exists(select 1 from public.auctions where card_instance_id=p_copy.id and status='active')
 and not exists(select 1 from public.trade_offers where status in('pending','quarantined')
   and (p_copy.id=any(offered_card_ids) or p_copy.id=any(requested_card_ids)))
 and not exists(select 1 from public.anticheat_trade_card_holds where card_id=p_copy.id)
 and not exists(select 1 from public.black_market_stock where card_instance_id=p_copy.id and card_id is not null)
$$;
revoke all on function public.market_request_copy_eligible(public.user_cards) from public,anon,authenticated,service_role;

-- Trade admission must recheck ownership under the same profile/card locks as settlement.
create function public.lock_trade_offer_inventory() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.user_profiles where user_id in(new.from_user,new.to_user) order by user_id for update;
 perform 1 from public.user_cards where id=any(new.offered_card_ids||new.requested_card_ids) order by id for update;
 if (select count(*) from public.user_cards where user_id=new.from_user and id=any(new.offered_card_ids))<>cardinality(new.offered_card_ids)
 or (select count(*) from public.user_cards where user_id=new.to_user and id=any(new.requested_card_ids))<>cardinality(new.requested_card_ids) then
   raise exception 'TRADE_CARD_UNAVAILABLE';
 end if;
 return new;
end $$;
revoke all on function public.lock_trade_offer_inventory() from public,anon,authenticated,service_role;
create trigger trade_offer_lock_inventory before insert or update of offered_card_ids,requested_card_ids on public.trade_offers
 for each row execute function public.lock_trade_offer_inventory();

create function public.close_market_request(p_id uuid,p_status text) returns text
language plpgsql security definer set search_path='' as $$
declare r public.market_requests%rowtype;
begin
 select * into r from public.market_requests where id=p_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 if r.status<>'open' then return r.status; end if;
 if p_status not in('cancelled','expired') or (p_status='expired' and r.expires_at>clock_timestamp()) then raise exception 'REQUEST_NOT_EXPIRED'; end if;
 perform public.credit_karas(r.buyer_id,r.price);
 update public.market_requests set status=p_status,closed_at=clock_timestamp() where id=r.id;
 return p_status;
end $$;
revoke all on function public.close_market_request(uuid,text) from public,anon,authenticated,service_role;

create function public.refund_deleting_market_requests() returns trigger
language plpgsql security definer set search_path='' as $$
declare r record;
begin
 for r in select id from public.market_requests where buyer_id=new.user_id and status='open' order by id for update loop
   perform public.close_market_request(r.id,'cancelled');
 end loop;
 return new;
end $$;
revoke all on function public.refund_deleting_market_requests() from public,anon,authenticated,service_role;
create trigger market_request_refund_before_deletion before insert on public.account_deletion_log
 for each row execute function public.refund_deleting_market_requests();

create function public.expire_market_requests() returns integer
language plpgsql security definer set search_path='' as $$
declare r record; total integer:=0;
begin
 for r in select id from public.market_requests where status='open' and expires_at<=clock_timestamp()
   order by expires_at,id limit 100 for update skip locked loop
   begin
     perform public.close_market_request(r.id,'expired'); total:=total+1;
   exception when deadlock_detected or lock_not_available then
     raise warning 'MARKET_REQUEST_EXPIRY_DEFERRED % (%)',r.id,sqlstate;
   end;
 end loop;
 return total;
end $$;
revoke all on function public.expire_market_requests() from public,anon,authenticated,service_role;
select cron.schedule('expire-market-requests','* * * * *','select public.expire_market_requests()');

create function public.market_request_notification_details(p_notification public.notifications) returns jsonb
language sql stable security definer set search_path='' as $$
 select case when p_notification.type='market_request_open' then coalesce((
 select jsonb_build_object('cardName',c.nom,'karaAmount',r.price) from public.market_requests r
 join public.cards c on c.id=r.card_id where r.id=p_notification.reference_id),'{}'::jsonb) else '{}'::jsonb end
$$;
revoke all on function public.market_request_notification_details(public.notifications) from public,anon,authenticated,service_role;
do $$ declare definition text; target regprocedure; begin
 select pg_get_constraintdef(oid) into definition from pg_constraint where conrelid='public.notifications'::regclass and conname='notifications_type_check';
 alter table public.notifications drop constraint notifications_type_check;
 execute 'alter table public.notifications add constraint notifications_type_check check(type=''market_request_open'' or ('||substring(definition from 8 for char_length(definition)-8)||'))';
 foreach target in array array['public.list_notifications(integer)'::regprocedure,'public.get_push_notification(uuid,timestamptz)'::regprocedure] loop
   definition:=pg_get_functiondef(target);
   if strpos(definition,'|| public.progress_notification_details(n)')=0 then raise exception 'REQUEST_NOTIFICATION_PATCH_MISSING'; end if;
   execute replace(definition,'|| public.progress_notification_details(n)','|| public.market_request_notification_details(n) || public.progress_notification_details(n)');
 end loop;
end $$;

create function public.set_market_request_notifications(p_enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 perform public.assert_player_not_banned();
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 if p_enabled is null then raise exception 'INVALID_REQUEST'; end if;
 insert into public.market_request_preferences(user_id,enabled) values(auth.uid(),p_enabled)
 on conflict(user_id) do update set enabled=excluded.enabled;
 return p_enabled;
end $$;

create function public.create_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; card public.cards%rowtype; result uuid; owner_id uuid; variant public.card_rarity;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 perform public.lock_market_request_accounts(array[player]);
 if p_price is null or p_price<10 or p_client_key is null or p_shiny is null or p_evolved is null then raise exception 'INVALID_REQUEST'; end if;
 select * into card from public.cards where id=p_card_id;
 if not found then raise exception 'REQUEST_CARD_INVALID'; end if;
 variant:=coalesce(p_rarity::public.card_rarity,card.rarete_base);
 if variant<>card.rarete_base or (p_shiny and variant not in('SSR','LR')) or (p_evolved and not ((variant='SSR' and p_shiny) or variant='LR')) then raise exception 'REQUEST_CARD_INVALID'; end if;
 perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||player::text,0));
 select * into r from public.market_requests where buyer_id=player and client_key=p_client_key;
 if found then
   if (r.card_id,r.price,r.rarity,r.is_shiny,r.is_evolved) is distinct from (p_card_id,p_price,variant,p_shiny,p_evolved) then raise exception 'REQUEST_RETRY_MISMATCH'; end if;
   return r.id;
 end if;
 select * into r from public.market_requests where buyer_id=player and card_id=p_card_id and rarity=variant
   and is_shiny=p_shiny and is_evolved=p_evolved and status='open' for update;
 if found then
   if r.expires_at>clock_timestamp() then raise exception 'REQUEST_ALREADY_OPEN'; end if;
   perform public.close_market_request(r.id,'expired');
 end if;
 perform public.debit_karas(player,p_price);
 insert into public.market_requests(buyer_id,card_id,rarity,is_shiny,is_evolved,price,client_key,expires_at)
 select player,p_card_id,variant,p_shiny,p_evolved,p_price,p_client_key,clock_timestamp()+lifetime from public.market_request_config
 returning id into result;
 if result is null then raise exception 'REQUEST_CONFIG_MISSING'; end if;
 for owner_id in select distinct uc.user_id from public.user_cards uc join public.market_request_preferences pref on pref.user_id=uc.user_id and pref.enabled
   where uc.user_id<>player and uc.card_id=p_card_id and uc.rarity=variant and uc.is_shiny=p_shiny and uc.is_evolved=p_evolved
     and public.market_request_copy_eligible(uc) and public.wall_actor_visible(uc.user_id)
     and not public.users_blocked(player,uc.user_id) order by uc.user_id loop
   insert into public.market_request_notification_limits(user_id,card_id,notified_at) values(owner_id,p_card_id,clock_timestamp())
   on conflict(user_id,card_id) do update set notified_at=excluded.notified_at
     where market_request_notification_limits.notified_at<=clock_timestamp()-interval '24 hours';
   if found then insert into public.notifications(user_id,type,reference_id) values(owner_id,'market_request_open',result) on conflict do nothing; end if;
 end loop;
 return result;
end $$;

create function public.cancel_market_request(p_id uuid) returns text
language plpgsql security definer set search_path='' as $$
declare r public.market_requests%rowtype;
begin
 perform public.assert_player_not_banned();
 if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
 perform public.lock_market_request_accounts(array[auth.uid()]);
 select * into r from public.market_requests where id=p_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 if r.buyer_id is distinct from auth.uid() then raise exception 'REQUEST_NOT_OWNER'; end if;
 return public.close_market_request(p_id,case when r.expires_at<=clock_timestamp() then 'expired' else 'cancelled' end);
end $$;

create function public.fill_market_request(p_id uuid,p_copy_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); r public.market_requests%rowtype; uc public.user_cards%rowtype; sale uuid; loadout jsonb;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 select * into r from public.market_requests where id=p_id;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 perform public.lock_market_request_accounts(array[player,r.buyer_id]);
 select * into r from public.market_requests where id=p_id for update;
 if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
 if r.buyer_id=player then raise exception 'REQUEST_SELF_SALE'; end if;
 if r.status='filled' then
   select id into sale from public.auctions where buy_request_id=r.id and seller_id=player and card_instance_id=p_copy_id;
   if sale is not null then return jsonb_build_object('status','filled','saleId',sale); end if;
 end if;
 if r.status<>'open' then raise exception 'REQUEST_CLOSED'; end if;
 perform 1 from public.user_profiles where user_id in(player,r.buyer_id) order by user_id for update;
 perform public.assert_player_not_banned(r.buyer_id);
 select * into uc from public.user_cards where id=p_copy_id for update;
 if r.expires_at<=clock_timestamp() then
   perform public.close_market_request(r.id,'expired'); return jsonb_build_object('status','expired');
 end if;
 if not found or uc.user_id is distinct from player then raise exception 'CARD_NOT_OWNED'; end if;
 if (uc.card_id,uc.rarity,uc.is_shiny,uc.is_evolved) is distinct from (r.card_id,r.rarity,r.is_shiny,r.is_evolved) then raise exception 'REQUEST_WRONG_CARD'; end if;
 if not public.market_request_copy_eligible(uc) then raise exception 'REQUEST_COPY_UNAVAILABLE'; end if;
 select coalesce(jsonb_object_agg(kind,cosmetic_id),'{}'::jsonb) into loadout from public.card_cosmetic_equipment where card_id=uc.id and user_id=player;
 -- Current market settlement credits the full price: no new fee policy.
 insert into public.auctions(card_instance_id,seller_id,buyer_id,starting_price,current_price,duration_minutes,ends_at,status,buy_request_id,cosmetic_loadout,card_snapshot)
 select uc.id,player,r.buyer_id,r.price,r.price,60,clock_timestamp(),'active',r.id,loadout,
   jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,'rarity',uc.rarity,'image',c.image_url,'catalogueImage',c.image_url,'shiny',uc.is_shiny,'isEvolved',uc.is_evolved)
 from public.cards c where c.id=r.card_id returning id into sale;
 -- This uncommitted transition runs the existing sold notifications, progress and anti-cheat triggers.
 if r.expires_at<=clock_timestamp() then raise exception 'REQUEST_CLOSED'; end if;
 update public.auctions set status='sold' where id=sale;
 update public.user_cards set user_id=r.buyer_id,folder_id=null,is_first_owner=false,date_obtention=clock_timestamp(),custom_image_url=null where id=uc.id;
 perform public.transfer_auction_card_cosmetics(uc.id,player,r.buyer_id,loadout);
 perform public.credit_karas(player,r.price);
 update public.market_requests set status='filled',closed_at=clock_timestamp() where id=r.id;
 insert into public.notifications(user_id,type,reference_id) values(r.buyer_id,'auction_won',sale) on conflict do nothing;
 return jsonb_build_object('status','filled','saleId',sale);
end $$;

create function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid(); result jsonb;
begin
 perform public.assert_player_not_banned();
 if player is null then raise exception 'AUTH_REQUIRED'; end if;
 select coalesce(jsonb_agg(item order by price desc,created_at,id),'[]'::jsonb) into result from (
 select r.price,r.created_at,r.id,jsonb_build_object('id',r.id,'buyerId',r.buyer_id,'price',r.price,'net',r.price,
   'status',case when r.status='open' and r.expires_at<=clock_timestamp() then 'expired' else r.status end,'refundPending',r.status='open' and r.expires_at<=clock_timestamp(),
   'expiresAt',r.expires_at,'createdAt',r.created_at,'mine',r.buyer_id=player,
   'saleId',(select id from public.auctions where buy_request_id=r.id),
   'card',jsonb_build_object('id',c.id,'name',c.nom,'category',c.categorie,'anime',c.franchise,'rarity',r.rarity,'image',c.image_url,'shiny',r.is_shiny,'isEvolved',r.is_evolved),
   'copies',(select coalesce(jsonb_agg(jsonb_build_object('id',uc.id,'obtainedAt',uc.date_obtention) order by uc.date_obtention,uc.id),'[]'::jsonb) from public.user_cards uc
     where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc))
 ) item
 from public.market_requests r join public.cards c on c.id=r.card_id
 where (not p_mine or r.buyer_id=player) and (p_mine or (r.status='open' and r.expires_at>clock_timestamp()))
   and (p_card_id is null or c.id=p_card_id) and (coalesce(p_query,'')='' or c.nom ilike '%'||left(p_query,200)||'%')
   and (p_shiny is null or r.is_shiny=p_shiny) and (p_evolved is null or r.is_evolved=p_evolved) and (p_rarity is null or r.rarity::text=p_rarity)
   and (not p_owned or exists(select 1 from public.user_cards uc where uc.user_id=player and uc.card_id=r.card_id and uc.rarity=r.rarity and uc.is_shiny=r.is_shiny and uc.is_evolved=r.is_evolved and public.market_request_copy_eligible(uc)))
 order by r.price desc,r.created_at,r.id limit least(100,greatest(1,coalesce(p_limit,50))) offset greatest(0,coalesce(p_offset,0))
 ) page;
 return jsonb_build_object('items',result,'notificationsEnabled',coalesce((select enabled from public.market_request_preferences where user_id=player),false));
end $$;

revoke all on function public.set_market_request_notifications(boolean),public.create_market_request(uuid,integer,uuid,boolean,boolean,text),public.cancel_market_request(uuid),public.fill_market_request(uuid,uuid),public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.set_market_request_notifications(boolean),public.create_market_request(uuid,integer,uuid,boolean,boolean,text),public.cancel_market_request(uuid),public.fill_market_request(uuid,uuid),public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text) to authenticated;
notify pgrst,'reload schema';
commit;

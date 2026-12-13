begin;
set local lock_timeout='5s';

-- Preserve the actual fee on each receipt. Older sales and auctions stay untaxed.
alter table public.auctions add column request_seller_fee integer not null default 0;

create function public.market_request_fee(p_price integer) returns integer
language sql immutable strict set search_path='' as $$
  select greatest(1,p_price/20);
$$;
revoke all on function public.market_request_fee(integer) from public,anon,authenticated,service_role;

-- Keep the existing lock order, idempotency, grouping and access checks intact.
do $migration$
declare
  target regprocedure;
  definition text;
begin
  definition:=pg_get_functiondef('public.fill_market_request(uuid,uuid)'::regprocedure);
  if strpos(definition,'perform public.credit_karas(player,r.price);')=0
     or strpos(definition,'update public.auctions set status=''sold'' where id=sale;')=0 then
    raise exception 'REQUEST_SETTLEMENT_PATCH_MISSING';
  end if;
  definition:=replace(definition,'-- Current market settlement credits the full price: no new fee policy.','');
  definition:=replace(definition,'perform public.credit_karas(player,r.price);',
    'perform public.credit_karas(player,r.price-public.market_request_fee(r.price));');
  execute replace(definition,'update public.auctions set status=''sold'' where id=sale;',
    'update public.auctions set status=''sold'',request_seller_fee=public.market_request_fee(r.price) where id=sale;');

  definition:=pg_get_functiondef('public.browse_market_requests(jsonb,text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid)'::regprocedure);
  if strpos(definition,'''net'',r.price,')=0 then raise exception 'REQUEST_NET_PATCH_MISSING'; end if;
  execute replace(definition,'''net'',r.price,','''net'',r.price-public.market_request_fee(r.price),');

  foreach target in array array['public.list_notifications(integer)'::regprocedure,'public.get_push_notification(uuid,timestamptz)'::regprocedure] loop
    definition:=pg_get_functiondef(target);
    if strpos(definition,'''karaAmount'',a.current_price)')=0 then raise exception 'REQUEST_RECEIPT_PATCH_MISSING'; end if;
    execute replace(definition,'''karaAmount'',a.current_price)','''karaAmount'',a.current_price-a.request_seller_fee)');
  end loop;
end $migration$;
commit;

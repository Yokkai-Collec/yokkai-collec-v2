begin;
set local lock_timeout='5s';

-- Historical records may refer to copies that have already changed hands.
drop trigger trade_offer_lock_inventory on public.trade_offers;
create trigger trade_offer_lock_inventory before insert or update of offered_card_ids,requested_card_ids on public.trade_offers
 for each row when (new.status in ('pending','quarantined'))
 execute function public.lock_trade_offer_inventory();

create or replace function public.create_market_request(p_card_id uuid,p_price integer,p_client_key uuid,
 p_shiny boolean default false,p_evolved boolean default false,p_rarity text default null) returns uuid
language plpgsql security definer set search_path='' as $$
declare reservation record;
begin
  perform public.assert_player_not_banned();
  select * into reservation from public.reserve_market_request(p_card_id,p_price,p_client_key,p_shiny,p_evolved,p_rarity);
  if reservation.is_new then perform public.notify_market_request_sellers(array[reservation.request_id]); end if;
  return reservation.request_id;
end $$;

create or replace function public.set_market_request_notifications(p_enabled boolean,p_duplicates boolean,p_minimum integer,p_filters jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  rarities text[]:=array(select distinct jsonb_array_elements_text(p_filters->'rarities'));
  excluded text[]:=array(select distinct btrim(jsonb_array_elements_text(p_filters->'excluded')));
begin
  perform public.assert_player_not_banned();
  if not (rarities <@ array['C','R','SR','SSR','LR']) or cardinality(excluded)>100
    or exists(select 1 from unnest(excluded) x where length(x) not between 1 and 250 or x is null)
    then raise exception 'INVALID_REQUEST'; end if;
  perform public.set_market_request_notifications(p_enabled,p_duplicates,p_minimum);
  update public.market_request_preferences set alert_rarities=rarities,excluded_licenses=excluded,
    best_only=coalesce((p_filters->>'bestOnly')::boolean,false),notify_outbid=coalesce((p_filters->>'outbid')::boolean,false)
    where user_id=auth.uid();
  return p_enabled;
end $$;

create or replace function public.get_active_market_request_count() returns integer
language plpgsql volatile security definer set search_path='' as $$
declare
  player uuid:=auth.uid();
  cutoff timestamptz:=clock_timestamp();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  return (select count(*)::int from public.market_requests
    where buyer_id=player and status='open' and expires_at>cutoff);
end $$;

create or replace function public.browse_market_requests(p_query text default '',p_owned boolean default false,p_mine boolean default false,p_card_id uuid default null,p_limit integer default 50,p_offset integer default 0,p_shiny boolean default null,p_evolved boolean default null,p_rarity text default null,p_category text default null,p_sort text default 'desc',p_notice uuid default null) returns jsonb
language sql volatile security definer set search_path='' as $$
  select public.assert_player_not_banned();
  select public.browse_market_requests('{}'::jsonb,p_query,p_owned,p_mine,p_card_id,p_limit,p_offset,p_shiny,p_evolved,p_rarity,p_category,p_sort,p_notice)
$$;

do $export$
declare
  source text := pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker constant text := 'return result;';
begin
  if array_length(string_to_array(source,marker),1) <> 2 then
    raise exception 'MARKET_EXPORT_PATCH_MISMATCH';
  end if;
  execute replace(source,marker,$body$
    result := result || jsonb_build_object(
      'market_requests',coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at,r.id) from (
        select id,card_id,rarity,is_shiny,is_evolved,price,status,created_at,expires_at,closed_at,cancel_on_acquisition
        from public.market_requests where buyer_id=p_user_id
      ) r),'[]'::jsonb),
      'market_request_preferences',(select jsonb_build_object(
        'enabled',enabled,'duplicates_only',duplicates_only,'minimum_price',minimum_price,
        'alert_rarities',alert_rarities,'excluded_licenses',excluded_licenses,'best_only',best_only,'notify_outbid',notify_outbid
      ) from public.market_request_preferences where user_id=p_user_id)
    );
    return result;
  $body$);
end $export$;

commit;

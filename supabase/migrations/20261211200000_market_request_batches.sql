begin;

-- One statement: any rejected item also rolls back prior reservations and notifications.
create function public.create_market_requests(p_requests jsonb) returns uuid[]
language plpgsql security definer set search_path='' as $$
declare item record; result uuid[] := '{}';
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_requests is null or jsonb_typeof(p_requests)<>'array' then raise exception 'INVALID_REQUEST'; end if;
  if jsonb_array_length(p_requests)<1 then raise exception 'INVALID_REQUEST'; end if;
  if jsonb_array_length(p_requests)>1000 then raise exception 'REQUEST_BATCH_TOO_LARGE'; end if;
  if exists(select 1 from jsonb_array_elements(p_requests) value
    where jsonb_typeof(value)<>'object' or jsonb_typeof(value->'price') is distinct from 'number') then
    raise exception 'INVALID_REQUEST';
  end if;
  if (select count(distinct client_key) from jsonb_to_recordset(p_requests) as x(client_key uuid))<>jsonb_array_length(p_requests) then
    raise exception 'INVALID_REQUEST';
  end if;
  perform public.lock_market_request_accounts(array[auth.uid()]);
  perform pg_advisory_xact_lock(hashtextextended('market-request-create:'||auth.uid()::text,0));
  -- Acquire every existing order before the first wallet debit, like fill/cancel/expiry.
  perform 1 from public.market_requests r where r.buyer_id=auth.uid() and (
    r.client_key in (select client_key from jsonb_to_recordset(p_requests) as x(client_key uuid))
    or (r.status='open' and r.card_id in (select card_id from jsonb_to_recordset(p_requests) as x(card_id uuid))))
    order by r.id for update;
  for item in select * from jsonb_to_recordset(p_requests) as x(card_id uuid,price integer,client_key uuid,shiny boolean,evolved boolean,rarity text)
    order by card_id,client_key loop
    result := array_append(result,public.create_market_request(item.card_id,item.price,item.client_key,
      coalesce(item.shiny,false),coalesce(item.evolved,false),item.rarity));
  end loop;
  return result;
exception when invalid_text_representation or numeric_value_out_of_range or invalid_parameter_value then
  raise exception 'INVALID_REQUEST';
end $$;

revoke all on function public.create_market_requests(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.create_market_requests(jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

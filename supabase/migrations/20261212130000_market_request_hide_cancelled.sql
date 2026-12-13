begin;

-- Keep refund records for retries, but exclude them before ranking and pagination.
do $migration$
declare
  definition text:=pg_get_functiondef('public.browse_market_requests(jsonb,text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid)'::regprocedure);
  counter text:=$counter$,[[:space:]]*'cancelled',count\(\*\) filter\(where status='cancelled'\)$counter$;
begin
  if strpos(definition,'when p_mine then r.buyer_id=player else')=0
     or definition !~ counter then
    raise exception 'REQUEST_HISTORY_PATCH_MISSING';
  end if;
  definition:=regexp_replace(definition,counter,'');
  execute replace(definition,'when p_mine then r.buyer_id=player else',
    'when p_mine then r.buyer_id=player and r.status<>''cancelled'' else');
end $migration$;

commit;

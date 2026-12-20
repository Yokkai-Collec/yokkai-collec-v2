begin;
set local lock_timeout = '3s';

-- ACCOUNT_BANNED signs out the caller. A banned counterparty must only
-- invalidate the quote, including when the ban follows the last page refresh.
do $patch$
declare
  source text;
  patch record;
begin
  for patch in select * from (values
    ('public.market_request_supplied_ids(uuid[],uuid)',
      'select b.buyer_id from (select distinct buyer_id from orders) b',
      $sql$select b.buyer_id from (select distinct buyer_id from orders) b
   join auth.users buyer on buyer.id=b.buyer_id
     and coalesce((to_jsonb(buyer)->>'banned_until')::timestamptz,'-infinity')<=now()$sql$),
    ('public.fill_market_request(uuid,uuid)',
      'perform public.assert_player_not_banned(r.buyer_id);',
      $sql$begin
   perform public.assert_player_not_banned(r.buyer_id);
 exception when sqlstate 'P0001' then
   if sqlerrm <> 'ACCOUNT_BANNED' then raise; end if;
   raise exception 'REQUEST_UNAVAILABLE';
 end;$sql$)
  ) as patches(signature, old_sql, new_sql)
  loop
    source := pg_get_functiondef(patch.signature::regprocedure);
    if cardinality(string_to_array(source, patch.old_sql)) <> 2 then
      raise exception 'Unexpected definition of %', patch.signature;
    end if;
    execute replace(source, patch.old_sql, patch.new_sql);
  end loop;
end
$patch$;
commit;

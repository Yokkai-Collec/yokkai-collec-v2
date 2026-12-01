begin;

do $patch$
declare
  definition text;
  updated text;
begin
  definition := pg_get_functiondef('public.admin_get_black_market_stock()'::regprocedure);
  updated := replace(definition,
    'order by selected desc, d.nom, s.card_instance_id limit 200',
    'order by selected desc, d.nom, s.card_instance_id');
  if updated = definition then raise exception 'BLACK_MARKET_ADMIN_STOCK_LIMIT_PATCH_MISSING'; end if;
  execute updated;
end $patch$;

commit;

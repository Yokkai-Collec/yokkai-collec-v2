begin;
set local lock_timeout = '3s';

do $export$
declare
  source text := pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker constant text := 'return result;';
begin
  if array_length(string_to_array(source, marker), 1) <> 2 then
    raise exception 'CARD_COSMETIC_EXPORT_PATCH_MISMATCH';
  end if;
  execute replace(source, marker, $body$
    result := result || jsonb_build_object(
      'card_cosmetic_inventory', coalesce((
        select jsonb_agg(jsonb_build_object(
          'cosmetic_id', p.cosmetic_id, 'quantity', p.quantity,
          'price_paid', p.price_paid, 'purchased_at', p.purchased_at
        ) order by p.purchased_at, p.cosmetic_id)
        from public.card_cosmetic_purchases p where p.user_id = p_user_id
      ), '[]'::jsonb),
      'card_cosmetic_orders', coalesce((
        select jsonb_agg(jsonb_build_object(
          'cosmetic_id', o.cosmetic_id, 'quantity', o.quantity, 'unit_price', o.unit_price
        ) order by o.request_id)
        from public.card_cosmetic_orders o where o.user_id = p_user_id
      ), '[]'::jsonb),
      'card_cosmetic_equipment', coalesce((
        select jsonb_agg(jsonb_build_object(
          'card_id', e.card_id, 'slot', e.kind, 'cosmetic_id', e.cosmetic_id
        ) order by e.card_id, e.kind)
        from public.card_cosmetic_equipment e
        join public.user_cards c on c.id = e.card_id and c.user_id = e.user_id
        where e.user_id = p_user_id
      ), '[]'::jsonb),
      'invocation_card_back', (
        select jsonb_build_object('cosmetic_id', b.cosmetic_id)
        from public.invocation_card_backs b where b.user_id = p_user_id
      )
    );
    if (select coalesce(sum(case when jsonb_typeof(value) = 'array' then jsonb_array_length(value)
      when jsonb_typeof(value) = 'object' then 1 else 0 end), 0) from jsonb_each(result)) > 100000
      or octet_length(result::text) > 26214400 then raise exception 'EXPORT_TOO_LARGE'; end if;
    return result;
  $body$);
end
$export$;

commit;

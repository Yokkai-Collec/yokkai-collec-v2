begin;
set local lock_timeout = '3s';

-- Extend the guarded export without exposing billing sources or notification IDs.
do $export$
declare
  source text := pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker constant text := 'return result;';
begin
  if array_length(string_to_array(source,marker),1) <> 2 then
    raise exception 'PRO_LOYALTY_EXPORT_PATCH_MISMATCH';
  end if;
  execute replace(source,marker,$body$
    result := result || jsonb_build_object('pro_loyalty', jsonb_build_object(
      'selected_month', (select badge_month from public.pro_badge_preferences where user_id=p_user_id),
      'highest_recorded_month', (select max(badge_month) from public.pro_badge_unlocks where user_id=p_user_id),
      'periods', coalesce((
        select jsonb_agg(jsonb_build_object('start', lower(span), 'end', upper(span)) order by lower(span))
        from unnest((select range_agg(coverage) from public.pro_loyalty_periods where user_id=p_user_id)) span
      ), '[]'::jsonb)
    ));
    if (select coalesce(sum(case when jsonb_typeof(value)='array' then jsonb_array_length(value)
      when jsonb_typeof(value)='object' then 1 else 0 end),0) from jsonb_each(result))>100000
      or octet_length(result::text)>26214400 then raise exception 'EXPORT_TOO_LARGE'; end if;
    return result;
  $body$);
end;
$export$;
notify pgrst,'reload schema';
commit;

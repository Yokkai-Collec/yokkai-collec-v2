begin;
set local lock_timeout = '5s';

do $export$
declare
  source text := pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
  marker constant text := 'return result;';
begin
  if array_length(string_to_array(source, marker), 1) <> 2 then
    raise exception 'CHRISTMAS_EXPORT_PATCH_MISMATCH';
  end if;
  execute replace(source, marker, $body$
    result := result || jsonb_build_object(
      'christmas_advent_claims', coalesce((
        select jsonb_agg(jsonb_build_object('day', day) order by day)
        from public.christmas_advent_claims where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_packs', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'granted_at', granted_at,
          'opened', opened_cards is not null) order by granted_at, id)
        from public.christmas_packs where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_tree_contributions', coalesce((
        select jsonb_agg(jsonb_build_object('amount', amount, 'created_at', created_at)
          order by created_at, request_id)
        from public.christmas_tree_contributions where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_tree_messages', coalesce((
        select jsonb_agg(jsonb_build_object('id', id, 'message', message, 'gif_url', gif_url,
          'created_at', created_at) order by created_at, id)
        from public.christmas_tree_messages where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_tree_milestone_claims', coalesce((
        select jsonb_agg(jsonb_build_object('milestone', milestone,
          'shop_gift_cosmetic_id', shop_gift_cosmetic_id) order by milestone)
        from public.christmas_tree_milestone_claims where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_tree_reward_receipts', coalesce((
        select jsonb_agg(milestone order by milestone)
        from public.christmas_tree_reward_receipts where user_id = p_user_id
      ), '[]'::jsonb),
      'christmas_tree_standing', (
        select jsonb_build_object('place', place, 'total', total)
        from public.christmas_tree_standings where user_id = p_user_id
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

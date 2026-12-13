begin;

create function public.get_market_request_owned_counts(p_card_ids uuid[]) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if coalesce(cardinality(p_card_ids),0)>1000 then raise exception 'INVALID_REQUEST'; end if;
  return (select coalesce(jsonb_object_agg(card_id,copies),'{}'::jsonb) from (
    select requested.card_id,count(uc.id) copies
    from (select distinct unnest(p_card_ids) card_id) requested
    left join public.user_cards uc on uc.card_id=requested.card_id and uc.user_id=auth.uid()
    where requested.card_id is not null group by requested.card_id
  ) counts);
end $$;

revoke all on function public.get_market_request_owned_counts(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_market_request_owned_counts(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;

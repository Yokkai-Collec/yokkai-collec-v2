begin;
set local lock_timeout='3s';

-- Opaque response validators only. Always run the existing access checks,
-- even when the caller has the latest snapshot. Keep the original RPCs
-- available for old tabs. No user payload or token is persisted.
create function public.get_trade_offers_if_changed(p_cursor jsonb,p_revision text)
returns json language plpgsql stable security invoker set search_path='' as $$
declare
  page jsonb:=public.list_trade_offers_page(p_cursor,100);
  revision text:=md5(auth.uid()::text||page::text);
begin
  if revision=p_revision then return json_build_object('revision',revision); end if;
  return json_build_object('revision',revision,'page',page);
end; $$;

create function public.get_trade_context_if_changed(p_friend_id uuid,p_revision text)
returns json language plpgsql stable security invoker set search_path='' as $$
declare
  payload json:=public.get_trade_context_compact(p_friend_id);
  revision text:=md5(auth.uid()::text||p_friend_id::text||payload::text);
begin
  if revision=p_revision then return json_build_object('revision',revision); end if;
  return json_build_object('revision',revision,'context',payload);
end; $$;

revoke all on function public.get_trade_offers_if_changed(jsonb,text),
  public.get_trade_context_if_changed(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.get_trade_offers_if_changed(jsonb,text),
  public.get_trade_context_if_changed(uuid,text) to authenticated;
commit;

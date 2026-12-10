begin;
set local lock_timeout = '3s';

-- A binder slot represents a catalogue card, but its lock state and selection
-- must account for every copy the viewer owns, including mixed locked states.
-- Keep the existing 100-card bound, authentication and first-copy ordering.
create or replace function public.get_collection_owned_copies(p_card_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare player uuid:=auth.uid();
begin
  if player is null then raise exception 'AUTH_REQUIRED' using errcode='P0001'; end if;
  if coalesce(cardinality(p_card_ids),0)>100 then raise exception 'COLLECTION_PAGE_INVALID' using errcode='P0001'; end if;
  return coalesce((select jsonb_agg(r.copy order by r.copy->>'id',
      case r.copy->>'rarity' when 'LR' then 0 when 'SSR' then 1 when 'SR' then 2 when 'R' then 3 else 4 end,
      floor(extract(epoch from date_trunc('milliseconds',(r.copy->>'obtainedAt')::timestamptz))*1000) desc,
      r.copy->>'instanceId' collate "C")
    from public.collection_ranked_copies(player,'',null,null,false,null,false,false,'rarity') r
    where (r.copy->>'id')::uuid=any(p_card_ids)),'[]'::jsonb);
end; $$;

revoke all on function public.get_collection_owned_copies(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.get_collection_owned_copies(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;

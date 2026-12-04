begin;

create function public.open_christmas_boosters(p_packs uuid[]) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  pack_id uuid;
  result jsonb := '[]'::jsonb;
begin
  if p_packs is null or cardinality(p_packs) not in (5, 10)
    or (select count(distinct id) from unnest(p_packs) as packs(id)) <> cardinality(p_packs)
  then
    raise exception 'INVALID_PACK_COUNT';
  end if;

  -- The single-pack function holds the player lock until this transaction ends.
  -- Every opening rolls back if any pack fails.
  foreach pack_id in array p_packs loop
    result := result || public.open_christmas_booster(pack_id);
  end loop;
  return result;
end;
$$;

revoke all on function public.open_christmas_boosters(uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.open_christmas_boosters(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;

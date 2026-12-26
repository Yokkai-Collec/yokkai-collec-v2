begin;
set local lock_timeout = '5s';

-- Reuse the compact context's authenticated, tradeable inventories. Never
-- expose provenance for locked, listed or unrelated copies. The conditional
-- reader hashes the JSON text, so order the sparse map by current copy ID.
do $patch$
declare
  definition text := pg_get_functiondef('public.get_trade_context_compact(uuid)'::regprocedure);
  anchor constant text := $key$'own', lots.own,$key$;
begin
  if cardinality(string_to_array(definition,anchor))<>2 then
    raise exception 'MYSTERY_TRADE_CONTEXT_PATCH_MISSING';
  end if;
  execute replace(definition,anchor,$editions$'mysteryEditions', (
      select coalesce(json_object_agg(e.id,
        json_build_object('closedAt',s.closed_at,'participants',s.participants)
        order by e.id), '{}'::json)
      from eligible e join public.mystery_special_editions s
        on coalesce(s.evolved_instance_id,s.card_instance_id)=e.id and s.card_id=e.card_id
    ),
    $editions$ || anchor);
end $patch$;
commit;

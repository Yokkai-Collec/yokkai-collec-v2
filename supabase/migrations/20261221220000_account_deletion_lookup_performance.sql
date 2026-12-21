begin;
set local lock_timeout = '5s';

-- The evidence snapshot looks up the earliest sale per auction, both at
-- request time and when Auth removes the account. Avoid scanning every sale.
create index anticheat_auction_sold_subject_time_idx
  on public.anticheat_events (subject_id, occurred_at)
  where event_type = 'auction_sold';

-- Compare the legacy UUID directly. Serializing the entire Storage row here
-- reads metadata for every unrelated object, including the global catalogue.
-- Keep owner_id and path checks, grants, locks and the second ownership check.
do $migration$
declare
  target regprocedure;
  expected integer;
  src text;
  needle constant text := $old$to_jsonb(o)->>'owner'=p_user_id::text$old$;
begin
  perform o.owner = null::uuid from storage.objects o limit 0;
  for target, expected in values
    ('public.begin_account_deletion(uuid)'::regprocedure, 1),
    ('public.prepare_account_deletion_without_billing(uuid)'::regprocedure, 2)
  loop
    src := pg_get_functiondef(target);
    if length(src) - length(replace(src,needle,'')) <> expected * length(needle) then
      raise exception 'Unexpected Storage ownership checks in %', target;
    end if;
    execute replace(src,needle,'o.owner=p_user_id');
  end loop;
end;
$migration$;

commit;

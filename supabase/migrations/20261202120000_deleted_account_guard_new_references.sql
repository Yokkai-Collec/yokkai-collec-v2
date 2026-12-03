begin;

set local lock_timeout = '5s';
set local statement_timeout = '10s';

-- Only refuse references an UPDATE adds or changes. Rows that already point to a
-- deleted account (e.g. a sold auction's seller) must still accept FK cascades:
-- destroying or evolving a card sets auctions.card_instance_id to null.
create or replace function public.guard_deleted_account()
returns trigger language plpgsql security definer set search_path='' as $$
declare player uuid:=auth.uid(); referenced uuid;
begin
  if player is not null then
    if exists(select 1 from public.account_deletion_log where user_id=player) then raise exception 'ACCOUNT_DELETED' using errcode='P0001'; end if;
    -- Shared until commit. The deletion fence waits for in-flight player writes,
    -- without holding auction/profile locks or changing their existing order.
    perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:'||player::text,0));
    if exists(select 1 from public.account_deletion_log where user_id=player) then raise exception 'ACCOUNT_DELETED' using errcode='P0001'; end if;
  end if;
  if tg_level='ROW' and player is not null then
    for referenced in select distinct value::uuid from jsonb_each_text(to_jsonb(new)) refs
      where key=any(array['user_id','friend_id','seller_id','buyer_id','from_user','to_user','reporter_id','reported_id','admin_user_id','actor_user_id','owner_id','blocker_id','blocked_id','granted_by'])
      and value<>player::text
      and value ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
      and (tg_op<>'UPDATE' or to_jsonb(old)->>refs.key is distinct from refs.value)
      order by value::uuid loop
      -- A row trigger may already hold its row lock. Once the fence is committed,
      -- refuse before waiting on cleanup's exclusive advisory lock.
      if exists(select 1 from public.account_deletion_log where user_id=referenced) then
        raise exception 'ACCOUNT_DELETED' using errcode='P0001';
      end if;
      perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:'||referenced::text,0));
      if exists(select 1 from public.account_deletion_log where user_id=referenced) then
        raise exception 'ACCOUNT_DELETED' using errcode='P0001';
      end if;
    end loop;
  end if;
  if tg_level='ROW' then return new; end if;
  return null;
end; $$;
revoke all on function public.guard_deleted_account() from public,anon,authenticated;

commit;

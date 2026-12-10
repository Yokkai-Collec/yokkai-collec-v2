begin;
set local lock_timeout='3s';

-- Preserve one removal ledger entry for every copy while inserting the rows
-- together. The former row trigger invoked an INSERT 100,000 times for a large
-- destruction. Ownership transfers retain their existing row-by-row trigger.
drop trigger user_cards_record_referral_pack_transfer on public.user_cards;
create trigger user_cards_record_referral_pack_transfer after update of user_id on public.user_cards
  for each row execute function public.record_referral_pack_card_transfer();
create function public.record_referral_pack_card_removals()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  insert into public.regular_pack_card_transfers(card_instance_id,from_user_id,transfer_type)
    select id,user_id,'removed' from removed_cards;
  return null;
end; $$;
revoke all on function public.record_referral_pack_card_removals() from public,anon,authenticated,service_role;
create trigger user_cards_record_referral_pack_removal after delete on public.user_cards
  referencing old table as removed_cards for each statement execute function public.record_referral_pack_card_removals();

-- A dedicated endpoint keeps the old public 2,000-copy contract unchanged.
-- Copy all of the current function's guards, lock order, rewards and progress
-- markers, changing only the entry point and the explicit size bound.
do $patch$
declare definition text; changed text;
begin
  definition:=pg_get_functiondef('public.discard_collection_cards(uuid[])'::regprocedure);
  changed:=replace(definition,'public.discard_collection_cards(','public.discard_collection_selection(');
  if changed=definition or strpos(changed,'requested_count > 2000')=0 then raise exception 'LARGE_DESTRUCTION_PATCH_MISMATCH'; end if;
  execute replace(changed,'requested_count > 2000','requested_count > 100000');
end;
$patch$;
revoke all on function public.discard_collection_selection(uuid[]) from public,anon,authenticated,service_role;
grant execute on function public.discard_collection_selection(uuid[]) to authenticated;
notify pgrst,'reload schema';
commit;

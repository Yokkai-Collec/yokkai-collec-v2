begin;
set local lock_timeout = '3s';

-- Mark only the inventory DELETE inside the private catalogue helper shared by
-- the single and bulk RPCs. Restore the transaction-local value immediately.
-- An error rolls back both the DELETE and set_config together.
do $migration$
declare
  original text := pg_get_functiondef('public.admin_delete_card_core(uuid)'::regprocedure);
  removal text := 'delete from public.user_cards where card_id = p_card_id;';
begin
  if array_length(string_to_array(original, removal), 1) is distinct from 2 then
    raise exception 'Unexpected admin_delete_card_core definition';
  end if;
  execute replace(original, removal, $block$
  declare previous_card text := current_setting('game.catalogue_removal', true);
  begin
    perform set_config('game.catalogue_removal', p_card_id::text, true);
    delete from public.user_cards where card_id = p_card_id;
    perform set_config('game.catalogue_removal', coalesce(previous_card, ''), true);
  end;
  $block$);
end;
$migration$;

-- A deleted account can still have copies while its profile exists. Only a
-- catalogue removal may skip its progress upsert. Keep the guards intact.
create or replace function public.capture_removed_card_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  card record;
  catalogue_card text := nullif(current_setting('game.catalogue_removal', true), '');
begin
  if catalogue_card is not null and not public.is_current_user_admin() then
    catalogue_card := null;
  end if;
  for card in
    select copies.user_id, jsonb_object_agg(copies.card_id, -copies.n) as deltas
    from (
      select user_id, card_id, count(*) as n
      from removed_stock_cards
      group by user_id, card_id
    ) copies
    where copies.card_id::text is distinct from catalogue_card or not exists (
      select 1 from public.account_deletion_log d where d.user_id = copies.user_id
    )
    group by copies.user_id
    order by copies.user_id
  loop
    perform public.apply_owned_card_deltas(card.user_id, card.deltas);
  end loop;
  return null;
end;
$$;

revoke all on function public.capture_removed_card_stock() from public, anon, authenticated, service_role;
commit;

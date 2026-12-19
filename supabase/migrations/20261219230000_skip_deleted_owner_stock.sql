begin;
set local lock_timeout = '3s';

-- Both catalogue RPCs use this private helper. Function SET is restored on
-- return, including when another action follows in the same transaction.
alter function public.admin_delete_card_core(uuid) set game.catalogue_removal = 'on';
alter function public.admin_remove_player_card(uuid) set game.catalogue_removal = 'off';

-- A deleted account can still have copies while its profile exists. Only a
-- catalogue removal may skip its progress upsert. Keep the guards intact.
create or replace function public.capture_removed_card_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  card record;
  catalogue_removal boolean := current_setting('game.catalogue_removal', true) is not distinct from 'on'
    and public.is_current_user_admin();
begin
  for card in
    select copies.user_id, jsonb_object_agg(copies.card_id, -copies.n) as deltas
    from (
      select user_id, card_id, count(*) as n
      from removed_stock_cards
      group by user_id, card_id
    ) copies
    where not catalogue_removal or not exists (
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

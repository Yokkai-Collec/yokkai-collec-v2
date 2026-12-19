begin;
set local lock_timeout = '3s';

-- A deleted account can still have copies while its profile exists. Removing
-- those copies must not upsert progress for it. Keep the account guards intact.
create or replace function public.capture_removed_card_stock()
returns trigger language plpgsql security definer set search_path = '' as $$
declare card record;
begin
  for card in
    select copies.user_id, jsonb_object_agg(copies.card_id, -copies.n) as deltas
    from (
      select user_id, card_id, count(*) as n
      from removed_stock_cards
      group by user_id, card_id
    ) copies
    where not exists (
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

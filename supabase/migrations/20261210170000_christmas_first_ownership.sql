begin;
set local lock_timeout = '5s';

do $$
declare
  definition text := pg_get_functiondef('public.open_christmas_booster(uuid)'::regprocedure);
  previous text := 'insert into public.user_cards(user_id, card_id, date_obtention, rarity)';
begin
  if array_length(string_to_array(definition, previous), 1) <> 2 then
    raise exception 'Christmas booster ownership insert has changed';
  end if;
  definition := replace(definition, previous,
    'insert into public.user_cards(user_id, card_id, date_obtention, rarity, is_first_owner)');
  execute replace(definition, 'values(player, picked.id, stamp, picked.rarete_base)',
    'values(player, picked.id, stamp, picked.rarete_base, true)');
end;
$$;

-- ALTER TABLE holds a SHARE ROW EXCLUSIVE lock until commit, blocking concurrent
-- writes while this metadata-only repair temporarily suspends the auction guard.
-- Restore it in this transaction; any failure rolls back both trigger changes.
alter table public.user_cards disable trigger user_cards_prevent_frozen_change;

-- Repair only copies still held by the opener at their original acquisition time.
-- Trades and auction settlements change date_obtention, including round trips.
update public.user_cards uc
set is_first_owner = true
from public.christmas_packs pack,
  lateral jsonb_array_elements(pack.opened_cards) opened
where uc.id = (opened->>'instanceId')::uuid
  and uc.card_id = (opened->>'id')::uuid
  and uc.user_id = pack.user_id
  and uc.date_obtention = (opened->>'obtainedAt')::timestamptz
  and not uc.is_first_owner and not uc.is_evolved;

-- Flush deferred ownership/banner checks before changing the trigger state.
set constraints all immediate;
alter table public.user_cards enable trigger user_cards_prevent_frozen_change;

notify pgrst, 'reload schema';
commit;

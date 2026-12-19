begin;
set local lock_timeout = '5s';

-- All four player discard RPCs run as owner and set the progress action before
-- deleting. Use the same statement boundary as the destruction rewards. Do not
-- recycle copies consumed by evolution, moderation, or account deletion.
create function public.recover_discarded_lr() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  player uuid := auth.uid();
  item record;
  recovered uuid[] := '{}';
begin
  if player is null or current_setting('game.progress_action', true) is distinct from 'destruction' then
    return null;
  end if;

  -- A legacy mixed evolution can carry two distinct #1s. Recover each original
  -- exactly once, never the Infinity on top of them. A non-#1 Shiny keeps its ID.
  for item in
    select c.id discarded_id, c.card_id,
      coalesce(f.card_instance_id, c.id) original_id,
      coalesce(f.is_shiny, c.is_shiny) shiny,
      f.evolved_instance_id evolved_id
    from discarded_copies c
    left join public.first_lr_copies f on f.card_id = c.card_id
      and coalesce(f.evolved_instance_id, f.card_instance_id) = c.id
    where c.user_id = player and c.rarity = 'LR'
      and (c.is_shiny or f.card_instance_id is not null)
    order by original_id
  loop
    if exists (select from public.user_cards where id = item.original_id)
      or cardinality(public.black_market_recovery_blocks(item.original_id)) > 0 then
      raise exception 'BLACK_MARKET_CARD_UNAVAILABLE';
    end if;
    if item.evolved_id is not null then
      update public.first_lr_copies set evolved_instance_id = null
        where card_instance_id = item.original_id and evolved_instance_id = item.discarded_id;
      if not found then raise exception 'BLACK_MARKET_CARD_UNAVAILABLE'; end if;
    end if;

    -- Sold copies retain an empty row referenced by past auctions. Only refill
    -- an empty slot; never overwrite another copy in custody.
    insert into public.black_market_stock as s
      (card_instance_id, source_user_id, card_id, rarity, is_shiny, is_evolved)
    values (item.original_id, player, item.card_id, 'LR', item.shiny, false)
    on conflict (card_instance_id) do update
      set source_user_id = excluded.source_user_id, recovered_at = clock_timestamp(),
          recovered_by = null, card_id = excluded.card_id, rarity = excluded.rarity,
          is_shiny = excluded.is_shiny, is_evolved = false
      where s.card_id is null;
    if not found then raise exception 'BLACK_MARKET_CARD_UNAVAILABLE'; end if;
    recovered := array_append(recovered, item.original_id);
  end loop;

  if cardinality(recovered) > 0 then
    insert into public.admin_audit_logs(action, metadata)
    values ('black_market.recover', jsonb_build_object(
      'automatic', true, 'reason', 'player_discard', 'sourceUserId', player,
      'cardIds', recovered, 'lr', cardinality(recovered), 'ssr', 0));
  end if;
  return null;
end;
$$;
revoke all on function public.recover_discarded_lr() from public, anon, authenticated, service_role;
create trigger user_cards_recover_discarded_lr after delete on public.user_cards
  referencing old table as discarded_copies
  for each statement execute function public.recover_discarded_lr();
commit;

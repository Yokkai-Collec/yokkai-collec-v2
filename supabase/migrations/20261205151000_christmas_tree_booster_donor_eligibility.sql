begin;

do $$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$    ) then raise exception 'CHRISTMAS_DISCORD_REQUIRED'; end if;
    insert into public.christmas_packs(user_id, kind, request_id)
      values(player, 'tree', p_request)$old$,
      $new$    ) then raise exception 'CHRISTMAS_DISCORD_REQUIRED'; end if;
    if not exists (
      select from public.christmas_tree_contributions where user_id = player
    ) and not exists (
      select from public.christmas_packs where user_id = player and kind = 'tree'
    ) then raise exception 'CHRISTMAS_TREE_DONATION_REQUIRED'; end if;
    insert into public.christmas_packs(user_id, kind, request_id)
      values(player, 'tree', p_request)$new$
    ),
    (
      'public.sync_christmas_tree_rewards(integer)',
      $old$    if discord_verified and season.tree_total >= season.tree_goal then$old$,
      $new$    if discord_verified and season.tree_total >= season.tree_goal and exists (
      select from public.christmas_tree_contributions where user_id = player
    ) then$new$
    )
  ) as patches(signature, previous, replacement)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if array_length(string_to_array(definition, patch.previous), 1) <> 2 then
      raise exception 'Christmas tree booster donation gate missing in %', patch.signature;
    end if;
    execute replace(definition, patch.previous, patch.replacement);
  end loop;
end;
$$;

commit;

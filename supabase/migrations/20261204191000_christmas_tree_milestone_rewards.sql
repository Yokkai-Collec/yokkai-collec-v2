begin;

alter table public.christmas_packs
  drop constraint christmas_packs_kind_check,
  add constraint christmas_packs_kind_check check (kind in ('christmas', 'advent', 'tree', 'tree_ssr'));

create table public.christmas_tree_milestone_claims (
  user_id uuid not null references auth.users(id) on delete cascade,
  milestone integer not null check (milestone in (25, 50, 75)),
  primary key (user_id, milestone)
);
alter table public.christmas_tree_milestone_claims enable row level security;
revoke all on public.christmas_tree_milestone_claims from public, anon, authenticated, service_role;

-- The event action holds the per-player Christmas lock and checks the event dates.
create function public.claim_christmas_tree_milestone(p_player uuid, p_milestone integer, p_request uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if p_milestone is null or p_milestone not in (25, 50, 75) then
    raise exception 'CHRISTMAS_INVALID_REQUEST';
  end if;
  if not exists (
    select 1 from public.christmas_event
      where singleton and tree_total::bigint * 100 >= tree_goal::bigint * p_milestone
  ) then
    raise exception 'CHRISTMAS_TREE_LOCKED';
  end if;

  insert into public.christmas_tree_milestone_claims(user_id, milestone)
    values (p_player, p_milestone) on conflict do nothing;
  if not found then return; end if;

  case p_milestone
    when 25 then
      update public.user_profiles set bonus_regular_packs = bonus_regular_packs + 1
        where user_id = p_player;
      if not found then raise exception 'PROFILE_MISSING'; end if;
    when 50 then
      insert into public.christmas_packs(user_id, kind, request_id)
        values (p_player, 'tree_ssr', p_request);
    when 75 then
      insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
        select p_player, id, 0, 1 from public.card_cosmetic_offers
        where id = 'showcase_frost_ssr' and kind = 'animation'
        on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;
      if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  end case;
end;
$$;
revoke all on function public.claim_christmas_tree_milestone(uuid, integer, uuid)
  from public, anon, authenticated, service_role;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.get_christmas_event()',
      $old$    'treeRewardClaimed',$old$,
      $new$    'treeMilestonesClaimed', coalesce((
      select jsonb_agg(c.milestone order by c.milestone)
      from public.christmas_tree_milestone_claims c where c.user_id = player
    ), '[]'::jsonb),
    'treeRewardClaimed',$new$
    ),
    (
      'public.christmas_event_action(text,integer,uuid)',
      $old$  when 'tree' then$old$,
      $new$  when 'tree_milestone' then
    perform public.claim_christmas_tree_milestone(player, p_value, p_request);
  when 'tree' then$new$
    ),
    (
      'public.open_christmas_booster(uuid)',
      $old$  end if;
  if pack.kind <> 'christmas' and chosen_lr is null$old$,
      $new$  elsif pack.kind = 'tree_ssr' then
    select id into chosen_lr from public.cards
      where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'SSR'
      order by random() limit 1;
  end if;
  if pack.kind <> 'christmas' and chosen_lr is null$new$
    )
  ) as patches(signature, old_sql, new_sql)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas milestone patch missing in %', patch.signature;
    end if;
    if patch.signature = 'public.open_christmas_booster(uuid)' then
      definition := replace(replace(definition, patch.old_sql, patch.new_sql), 'chosen_lr', 'guaranteed_card');
    else
      definition := replace(definition, patch.old_sql, patch.new_sql);
    end if;
    execute definition;
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

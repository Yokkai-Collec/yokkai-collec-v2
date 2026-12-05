begin;

alter table public.christmas_packs
  drop constraint christmas_packs_kind_check,
  add constraint christmas_packs_kind_check check (kind in ('christmas', 'advent', 'tree', 'tree_ssr', 'tree_double_ssr'));

create or replace function public.claim_christmas_tree_milestone(p_player uuid, p_milestone integer, p_request uuid)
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

  if p_milestone = 25 then
    insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
      select p_player, id, 0, 1 from public.card_cosmetic_offers
      where id = 'showcase_frost_ssr' and kind = 'animation'
      on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;
    if not found then raise exception 'CHRISTMAS_GIFT_UNAVAILABLE'; end if;
  else
    insert into public.christmas_packs(user_id, kind, request_id)
      values (p_player, case when p_milestone = 50 then 'tree_ssr' else 'tree_double_ssr' end, p_request);
  end if;
end;
$$;

-- Preserve earlier claims and give their owners the updated reward.
insert into public.card_cosmetic_purchases as inventory(user_id, cosmetic_id, price_paid, quantity)
select c.user_id, o.id, 0, 1
from public.christmas_tree_milestone_claims c
join public.card_cosmetic_offers o on o.id = 'showcase_frost_ssr' and o.kind = 'animation'
where c.milestone = 25
  and not exists (
    select 1 from public.christmas_tree_milestone_claims old
    where old.user_id = c.user_id and old.milestone = 75
  )
on conflict (user_id, cosmetic_id) do update set quantity = inventory.quantity + excluded.quantity;

insert into public.christmas_packs(user_id, kind, request_id)
select user_id, 'tree_double_ssr', gen_random_uuid()
from public.christmas_tree_milestone_claims where milestone = 75
on conflict do nothing;

do $patch$
declare
  definition text := replace(pg_get_functiondef('public.open_christmas_booster(uuid)'::regprocedure), chr(13), '');
  patch record;
begin
  for patch in select * from (values
    (
      $old$  guaranteed_card uuid;$old$,
      $new$  guaranteed_card uuid;
  second_guaranteed_card uuid;$new$
    ),
    (
      $old$  elsif pack.kind = 'tree_ssr' then
    select id into guaranteed_card from public.cards
      where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'SSR'
      order by random() limit 1;
  end if;$old$,
      $new$  elsif pack.kind in ('tree_ssr', 'tree_double_ssr') then
    select id into guaranteed_card from public.cards
      where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'SSR'
      order by random() limit 1;
    if pack.kind = 'tree_double_ssr' then
      select id into second_guaranteed_card from public.cards
        where source = 'manual' and event_only and starts_with(source_id, 'christmas-') and rarete_base = 'SSR'
          and id <> guaranteed_card
        order by random() limit 1;
      if second_guaranteed_card is null then raise exception 'CHRISTMAS_ROSTER_INCOMPLETE'; end if;
    end if;
  end if;$new$
    ),
    (
      $old$        and c.id is distinct from guaranteed_card
      order by draw_rank limit case when guaranteed_card is null then 3 else 2 end$old$,
      $new$        and c.id is distinct from guaranteed_card
        and c.id is distinct from second_guaranteed_card
      order by draw_rank limit (3 - num_nonnulls(guaranteed_card, second_guaranteed_card))$new$
    ),
    (
      $old$      union all select guaranteed_card, null where guaranteed_card is not null$old$,
      $new$      union all select guaranteed_card, null where guaranteed_card is not null
      union all select second_guaranteed_card, null where second_guaranteed_card is not null$new$
    )
  ) as patches(old_sql, new_sql)
  loop
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas booster patch missing: %', patch.old_sql;
    end if;
    definition := replace(definition, patch.old_sql, patch.new_sql);
  end loop;
  execute definition;
end $patch$;

notify pgrst, 'reload schema';
commit;

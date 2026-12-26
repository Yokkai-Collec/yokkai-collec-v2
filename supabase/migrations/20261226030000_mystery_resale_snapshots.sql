begin;
set local lock_timeout = '5s';

-- A consumed copy clears auctions.card_instance_id. Keep the public origin
-- on the sale itself, including offers settled by an instant purchase.
create function public.stamp_mystery_resale() returns trigger
language plpgsql set search_path = '' as $$
declare
  origin jsonb;
begin
  select jsonb_build_object('closedAt',e.closed_at,'participants',e.participants)
    into origin from public.mystery_special_editions e
    where e.card_instance_id=new.card_instance_id or e.evolved_instance_id=new.card_instance_id;
  if origin is not null then
    new.card_snapshot := new.card_snapshot || jsonb_build_object('mysteryEdition',origin);
  end if;
  return new;
end $$;
revoke all on function public.stamp_mystery_resale() from public, anon, authenticated, service_role;

-- PostgreSQL runs this after capture_sold_auction_card (alphabetical order).
-- Instant purchases already have a snapshot when transitioning to sold.
create trigger stamp_mystery_resale before insert or update of status on public.auctions
for each row when (new.status='sold' and new.card_instance_id is not null
  and new.card_snapshot is not null and not new.is_mystery and not new.is_black_market)
execute function public.stamp_mystery_resale();

-- Keep the existing authentication, request limit and inventory path.
do $patch$
declare
  definition text := pg_get_functiondef('public.get_mystery_special_editions(uuid[],boolean)'::regprocedure);
  anchor constant text := 'where a.id = any(p_ids);';
begin
  if cardinality(string_to_array(definition,anchor))<>2 then
    raise exception 'MYSTERY_RESALE_PATCH_MISSING';
  end if;
  execute replace(definition,anchor,$lookup$
      where a.id = any(p_ids)
      union all
      select a.id,(a.card_snapshot #>> '{mysteryEdition,closedAt}')::timestamptz,
        (a.card_snapshot #>> '{mysteryEdition,participants}')::integer
      from public.auctions a
      where a.id = any(p_ids) and a.status='sold' and a.card_instance_id is null
        and a.card_snapshot ? 'mysteryEdition';
  $lookup$);
end $patch$;
commit;

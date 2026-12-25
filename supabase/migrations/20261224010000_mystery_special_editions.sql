begin;
set local lock_timeout = '5s';

-- Provenance belongs to the minted copy. Neither the owner's acquisition
-- timestamp nor the transferable cosmetic slots are stable across transfers.
create table public.mystery_special_editions (
  card_instance_id uuid primary key,
  card_id uuid not null,
  issued_id bigint generated always as identity,
  evolved_instance_id uuid unique,
  auction_id uuid not null unique,
  closed_at timestamptz not null,
  participants integer not null check (participants >= 100)
);
create unique index mystery_card_issues on public.mystery_special_editions(card_id,issued_id);
revoke all on sequence public.mystery_special_editions_issued_id_seq from public, anon, authenticated, service_role;
alter table public.mystery_special_editions enable row level security;
revoke all on public.mystery_special_editions from public, anon, authenticated, service_role;

create function public.stamp_mystery_special_edition() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  total integer;
begin
  select count(distinct bidder_id) into total
    from public.bids where auction_id = new.id;
  if total >= 100 then
    insert into public.mystery_special_editions
      (card_instance_id, card_id, auction_id, closed_at, participants)
      values (new.card_instance_id, (new.card_snapshot->>'id')::uuid, new.id, new.ends_at, total);
    new.card_snapshot := new.card_snapshot || jsonb_build_object(
      'mysteryEdition', jsonb_build_object('closedAt', new.ends_at, 'participants', total)
    );
  end if;
  return new;
end $$;
revoke all on function public.stamp_mystery_special_edition() from public, anon, authenticated, service_role;

-- Only the winner's final copy, never an unclaimed draw or a regular resale.
create trigger stamp_mystery_special_edition
before update of status, card_instance_id on public.auctions
for each row when (new.is_mystery and new.status = 'sold' and new.buyer_id is not null
  and old.card_instance_id is null and new.card_instance_id is not null)
execute function public.stamp_mystery_special_edition();

-- Link the single oldest origin inside each existing fusion transaction.
-- Preserve the original IDs for past trade snapshots and auction history.
do $patch$
declare
  signature regprocedure;
  definition text;
  anchor constant text := 'returning id into evolved_id;';
begin
  foreach signature in array array['public.evolve_lr_card(uuid[])'::regprocedure,
                                   'public.evolve_ssr_card(uuid[])'::regprocedure] loop
    definition := pg_get_functiondef(signature);
    if array_length(string_to_array(definition, anchor), 1) is distinct from 2 then
      raise exception 'Missing unique Infinity creation point in %', signature;
    end if;
    execute replace(definition, anchor, anchor || $inherit$
      update public.mystery_special_editions set evolved_instance_id = evolved_id
      where card_instance_id = (
        select source.card_instance_id from public.mystery_special_editions source
        where source.card_instance_id = any(p_card_instance_ids)
          and source.evolved_instance_id is null
        order by source.closed_at, source.card_instance_id
        limit 1
      );
    $inherit$);
  end loop;
end $patch$;

-- The market exposes listing IDs instead of inventory IDs. Return only
-- requested keys and public edition data, never the owner's identity.
create function public.get_mystery_special_editions(p_ids uuid[], p_listings boolean default false)
returns table (id uuid, "closedAt" timestamptz, participants integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.assert_player_not_banned();
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  if p_ids is null or cardinality(p_ids) > 500 then raise exception 'INVALID_EDITION_IDS'; end if;
  if p_listings then
    return query select a.id, e.closed_at, e.participants
      from public.auctions a join public.mystery_special_editions e
        on e.card_instance_id = a.card_instance_id or e.evolved_instance_id = a.card_instance_id
      where a.id = any(p_ids);
  else
    return query select e.card_instance_id, e.closed_at, e.participants
      from public.mystery_special_editions e where e.card_instance_id = any(p_ids)
      union all
      select e.evolved_instance_id, e.closed_at, e.participants
      from public.mystery_special_editions e where e.evolved_instance_id = any(p_ids);
  end if;
end $$;
revoke all on function public.get_mystery_special_editions(uuid[], boolean) from public, anon, authenticated, service_role;
grant execute on function public.get_mystery_special_editions(uuid[], boolean) to authenticated;

-- A serial counts issues of this catalogue card, even after destruction. Only
-- surviving copies count towards circulation. Infinity carries its source number.
create function public.get_mystery_certificate(p_instance_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  return (
    select jsonb_build_object(
      'date', e.closed_at, 'participants', e.participants,
      'firstOwner', profile.pseudo,
      'serial', (select count(*) from public.mystery_special_editions s
                 where s.card_id=e.card_id and s.issued_id<=e.issued_id),
      'copies', (select count(*) from public.mystery_special_editions s
                 join public.user_cards c on c.id=coalesce(s.evolved_instance_id,s.card_instance_id)
                 where s.card_id=e.card_id)
    )
    from public.mystery_special_editions e
    join public.user_cards current_copy on current_copy.id=p_instance_id
    left join public.auctions a on a.id=e.auction_id
    left join public.user_profiles profile on profile.user_id=a.buyer_id
      and not exists(select from public.account_deletion_log d where d.user_id=a.buyer_id)
    where (e.card_instance_id=p_instance_id or e.evolved_instance_id=p_instance_id)
      and current_copy.card_id=e.card_id
  );
end $$;
revoke all on function public.get_mystery_certificate(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_mystery_certificate(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;

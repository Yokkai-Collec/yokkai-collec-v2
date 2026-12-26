begin;
set local lock_timeout = '5s';

-- One result per participant. The winner's existing notice changes in place
-- so a returning player never sees an obsolete request to pick a second time.
alter table public.mystery_v2_rounds add column choice_reminded_at timestamptz;

create function public.mystery_result_notice(p_auction uuid, p_recipient uuid)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('mysteryResult',case
      when r.automatic then 'automatic'
      when r.deadline is null or r.chosen is not null then 'won'
      when r.choice_reminded_at is not null then 'reminder'
      else 'choice' end)
    from public.mystery_v2_rounds r
    join public.auctions a on a.id=r.auction_id
    where a.id=p_auction and a.buyer_id=p_recipient and a.status='sold'
  ),'{}'::jsonb);
$$;
revoke all on function public.mystery_result_notice(uuid,uuid) from public,anon,authenticated,service_role;

-- Advance the push version for the six-hour reminder and the automatic
-- award. A manual selection just acknowledges the original notice, waking
-- Realtime clients without sending another push to the player.
create function public.refresh_mystery_choice_notice() returns trigger
language plpgsql set search_path = '' as $$
declare manual boolean := new.chosen is not null and not new.automatic;
begin
  update public.notifications n
    set created_at=case when manual then n.created_at else clock_timestamp() end,
        read_at=case when manual then coalesce(n.read_at,clock_timestamp()) end
    from public.auctions a
    where a.id=new.auction_id and n.user_id=a.buyer_id
      and n.type='mystery_auction_result' and n.reference_id=a.id;
  return new;
end $$;
revoke all on function public.refresh_mystery_choice_notice() from public,anon,authenticated,service_role;
create trigger refresh_mystery_choice_notice
after update of choice_reminded_at,chosen on public.mystery_v2_rounds
for each row when (old.chosen is null and (new.chosen is not null or
  (old.choice_reminded_at is null and new.choice_reminded_at is not null)))
execute function public.refresh_mystery_choice_notice();

-- Reuse the minute worker and the same auction -> round lock order as claims.
-- An interrupted worker can catch up until expiry, but can never remind twice.
create or replace function public.expire_mystery_choices() returns void
language plpgsql set search_path = '' as $$
declare target uuid;
begin
  for target in select a.id from public.mystery_v2_rounds r join public.auctions a on a.id=r.auction_id
    where r.chosen is null and r.deadline<=statement_timestamp() and a.status='sold'
    order by r.deadline limit 32 for update of a skip locked
  loop
    begin
      perform public.resolve_mystery_v2(target,null,null);
    exception when deadlock_detected or lock_not_available then
      raise warning 'MYSTERY_CHOICE_DEFERRED %',target;
    end;
  end loop;

  with due as (
    select a.id from public.mystery_v2_rounds r join public.auctions a on a.id=r.auction_id
    where a.status='sold' and a.buyer_id is not null and r.chosen is null
      and r.choice_reminded_at is null and r.deadline>statement_timestamp()
      and r.deadline<=statement_timestamp()+interval '6 hours'
    order by r.deadline limit 32 for update of a skip locked
  )
  update public.mystery_v2_rounds r set choice_reminded_at=clock_timestamp()
    from due where r.auction_id=due.id and r.chosen is null
      and r.choice_reminded_at is null and r.deadline>clock_timestamp();
end $$;

-- Keep the existing protected visibility, recipient and push-version checks.
-- The compact bell needs the same winner signal to invalidate the collection
-- even when the notifications panel is closed.
do $patch$
declare
  fn regprocedure;
  definition text;
  anchor text;
  extra constant text := $extra$ || case when n.type='mystery_auction_result'
    then public.mystery_result_notice(n.reference_id,n.user_id) else '{}'::jsonb end$extra$;
begin
  foreach fn in array array['public.list_notifications(integer)'::regprocedure,
    'public.get_push_notification(uuid,timestamptz)'::regprocedure,
    'public.get_notification_badge()'::regprocedure] loop
    definition := pg_get_functiondef(fn);
    anchor := 'public.market_request_notification_details(n)';
    if fn='public.get_notification_badge()'::regprocedure then
      anchor := $filter$filter(where n.type in ('auction_won','auction_sold'$filter$;
      if cardinality(string_to_array(definition,anchor))<>2 then
        raise exception 'MYSTERY_NOTICE_FILTER_MISSING %',fn;
      end if;
      definition := replace(definition,anchor,anchor || ',''mystery_auction_result''');
      anchor := $changes$'createdAt',n.created_at,'referenceId',n.reference_id)$changes$;
    end if;
    if cardinality(string_to_array(definition,anchor))<>2 then
      raise exception 'MYSTERY_NOTICE_PROJECTION_MISSING %',fn;
    end if;
    execute replace(definition,anchor,anchor || extra);
  end loop;
end $patch$;
commit;

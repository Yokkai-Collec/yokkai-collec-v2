begin;
set local lock_timeout = '3s';

-- These titles are independent of Prestige eligibility and the first card choice.
-- Keep the last known name even if a binder is later retired or merged.
alter table public.player_title_catalog
  add column completion_key text unique,
  add column completion_name text,
  add column completion_categories text[];

create view public.binder_completion_catalogue with (security_invoker = true) as
select binder_key, 'full_' || md5(binder_key) as id, min(display_name) as license,
  array_agg(distinct category order by category) as categories
from public.catalogue_binder_links
group by binder_key having bool_or(counts_for_completion);
revoke all on public.binder_completion_catalogue from public, anon, authenticated, service_role;

create function public.refresh_completion_titles() returns void
language sql security definer set search_path = '' as $$
  insert into public.player_title_catalog as t (id,completion_key,completion_name,completion_categories)
    select id,binder_key,license,categories from public.binder_completion_catalogue
    order by id
    on conflict(id) do update set
      completion_name=excluded.completion_name, completion_categories=excluded.completion_categories
    where (t.completion_name,t.completion_categories) is distinct from
      (excluded.completion_name,excluded.completion_categories)
$$;
revoke all on function public.refresh_completion_titles() from public, anon, authenticated, service_role;

create function public.on_completion_catalogue_refresh() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.refresh_completion_titles();
  return null;
end;
$$;
revoke all on function public.on_completion_catalogue_refresh() from public, anon, authenticated, service_role;
create trigger sync_completion_titles after update of built_version on public.catalogue_links_cache_state
  for each row when (new.version = new.built_version) execute function public.on_completion_catalogue_refresh();
select public.refresh_completion_titles();

-- Only public licence metadata. Retired titles can still be displayed by their owners.
create function public.get_binder_completion_titles() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id,jsonb_build_object(
    'name',t.completion_name,'categories',t.completion_categories,'active',coalesce(b.total,0)>0
  )), '{}'::jsonb)
  from public.player_title_catalog t left join public.catalogue_binder_totals b
    on b.binder_key=t.completion_key
  where t.completion_key is not null
$$;
revoke all on function public.get_binder_completion_titles() from public, anon, authenticated, service_role;
grant execute on function public.get_binder_completion_titles() to authenticated;

-- Settle both halves in the same statement. Otherwise the recipient can
-- temporarily own both lots and earn a completion title and a paid reward.
do $trade$
declare
  src text:=pg_get_functiondef('public.anticheat_settle_trade(public.trade_offers,uuid)'::regprocedure);
  previous text:=$old$update public.user_cards set user_id=p_offer.to_user,folder_id=null,is_first_owner=false,date_obtention=clock_timestamp()
    where id=any(p_offer.offered_card_ids);
  update public.user_cards set user_id=p_offer.from_user,folder_id=null,is_first_owner=false,date_obtention=clock_timestamp()
    where id=any(p_offer.requested_card_ids);$old$;
begin
  if array_length(string_to_array(src,previous),1) is distinct from 2 then
    raise exception 'PRESTIGE_TRADE_SETTLEMENT_DRIFT';
  end if;
  execute replace(src,previous,$new$update public.user_cards
    set user_id=case when id=any(p_offer.offered_card_ids) then p_offer.to_user else p_offer.from_user end,
        folder_id=null,is_first_owner=false,date_obtention=clock_timestamp()
    where id=any(p_offer.offered_card_ids) or id=any(p_offer.requested_card_ids);$new$);
end;
$trade$;

-- One check per affected owner and binder, regardless of pack size or duplicate copies.
create function public.on_cards_check_completion_titles() returns trigger
language plpgsql security definer set search_path = '' as $$
declare owners uuid[]; acquired uuid[];
begin
  if tg_op='UPDATE' then
    select array_agg(n.user_id),array_agg(n.card_id) into owners,acquired from new_cards n join old_cards o using(id)
    where (n.user_id,n.card_id) is distinct from (o.user_id,o.card_id);
  else
    select array_agg(n.user_id),array_agg(n.card_id) into owners,acquired from new_cards n;
  end if;
  if acquired is null then return null; end if;

  -- During a catalogue rebuild the live links can already contain a brand new licence.
  if exists(select 1 from public.catalogue_links_cache_state where singleton and version<>built_version)
     and exists(select 1 from unnest(owners,acquired) n(user_id,card_id) join public.catalogue_binder_links l using(card_id)
        where l.counts_for_completion and not exists(
          select 1 from public.player_title_catalog t where t.completion_key=l.binder_key)) then
    perform public.refresh_completion_titles();
  end if;

  with candidates as materialized (
    select distinct n.user_id,l.binder_key,t.id from unnest(owners,acquired) n(user_id,card_id)
    join public.catalogue_binder_links l using(card_id)
    join public.player_title_catalog t on t.completion_key=l.binder_key
    where l.counts_for_completion and not exists (
      select 1 from public.player_title_unlocks u where u.user_id=n.user_id and u.title_id=t.id)
  )
  insert into public.player_title_unlocks(user_id,title_id)
    select c.user_id,c.id from candidates c
    where not exists (
      select 1 from public.catalogue_binder_links l
      where l.binder_key=c.binder_key and l.counts_for_completion and not exists (
        select 1 from public.user_cards u where u.user_id=c.user_id and u.card_id=l.card_id))
    order by c.user_id,c.id on conflict do nothing;
  return null;
end;
$$;
revoke all on function public.on_cards_check_completion_titles() from public, anon, authenticated, service_role;
create trigger completion_titles_insert after insert on public.user_cards
  referencing new table as new_cards for each statement execute function public.on_cards_check_completion_titles();
create trigger completion_titles_transfer after update on public.user_cards
  referencing old table as old_cards new table as new_cards for each statement execute function public.on_cards_check_completion_titles();

-- A catalogue edit or concurrent acquisitions can also complete a binder.
-- Reconcile only the authoritative, versioned progress computed by the score worker.
create function public.reconcile_completion_titles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.player_title_unlocks(user_id,title_id)
    select new.user_id,t.id from jsonb_each_text(new.binder_progress->'counts') p
    join public.catalogue_binder_totals_cache b on b.binder_key=p.key
    join public.player_title_catalog t on t.completion_key=p.key
    where b.total>0 and p.value::integer=b.total and exists (
      select 1 from public.catalogue_links_cache_state s where s.singleton
        and s.version=s.built_version and s.version::text=new.binder_progress->>'version')
    order by t.id on conflict do nothing;
  return null;
end;
$$;
revoke all on function public.reconcile_completion_titles() from public, anon, authenticated, service_role;
create trigger reconcile_completion_titles after insert or update of binder_progress on public.collection_scores
  for each row when (new.binder_progress is not null) execute function public.reconcile_completion_titles();

-- Keep the existing bell and Web Push paths, including the fallback for static titles.
-- The PRO notification wrapper delegates title lookups to this function.
do $projection$
declare source text:=pg_get_functiondef('public.non_pro_progress_notification_details(public.notifications)'::regprocedure);
  original text:='select id from public.player_title_catalog where notification_ref=note.reference_id';
begin
  if strpos(source, original)=0 then raise exception 'Unexpected notification projection'; end if;
  execute replace(source, original, original || $extra$
    ), 'titleLicense', (
      select completion_name from public.player_title_catalog where notification_ref=note.reference_id$extra$);
end;
$projection$;
notify pgrst, 'reload schema';

-- Existing completions appear in the profile
-- without flooding the bell. A Prestige record also proves a past completion.
-- Start with owners of one required card per binder (rarest tier first).
-- Probe the (user_id, card_id) index until the first missing card instead
-- of grouping every copy in user_cards while its write lock is held.
with required as materialized (
  select l.binder_key, array_agg(l.card_id order by c.rarete_base desc, l.card_id) as ids
  from public.catalogue_binder_links l join public.cards c on c.id=l.card_id
  where l.counts_for_completion
  group by l.binder_key
)
insert into public.player_title_unlocks(user_id,title_id,seen_at)
  select completed.user_id,t.id,now()
  from (
    select user_id,binder_key from public.binder_prestige where stage>=1
    union
    select owner.user_id,r.binder_key from required r
    cross join lateral (
      select distinct u.user_id from public.user_cards u where u.card_id=r.ids[1]
    ) owner
    where not exists (
      select 1 from unnest(r.ids) needed(card_id)
      where not exists (
        select 1 from public.user_cards u
        where u.user_id=owner.user_id and u.card_id=needed.card_id
      )
    )
  ) completed join public.player_title_catalog t on t.completion_key=completed.binder_key
  order by completed.user_id,t.id on conflict do nothing;

commit;

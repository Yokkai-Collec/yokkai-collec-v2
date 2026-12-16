begin;

-- One private set of covered intervals per member and source. No subscription
-- identifiers or separate event log. A gap is retained even on row deletion.
create table public.pro_loyalty_periods (
  user_id uuid not null references auth.users(id) on delete cascade,
  source text not null,
  coverage tstzmultirange not null,
  primary key(user_id,source)
);
alter table public.pro_loyalty_periods enable row level security;
revoke all on public.pro_loyalty_periods from public, anon, authenticated, service_role;
grant select,insert,update on public.pro_loyalty_periods to service_role;

-- Legacy mirrors do not contain a full payment history. Use the best
-- available marker once, and never move it forward on routine refresh.
with legacy(user_id,source,started,until_at) as (
  select g.user_id,'grant',g.created_at,coalesce(g.expires_at,'infinity')
    from public.pro_access_grants g
  union all
  select b.user_id,b.scope,coalesce(b.checkout_started_at,b.created_at),
    greatest(b.period_end,b.renewal_grace_until)
    from public.billing_accounts b
    where not b.risk_hold and b.deletion_confirmed_at is null and b.verified_at is not null
      and (b.status='active' or (b.status='canceled' and b.period_end<=statement_timestamp()))
  union all
  select w.user_id,'whop',coalesce(h.created_at,b.checkout_started_at,b.created_at,w.verified_at),
    greatest(w.access_until,case when not w.cancel_at_period_end then w.renewal_grace_until end)
    from public.whop_live_accounts w
    left join public.billing_accounts b on b.user_id=w.user_id and b.stripe_customer_id=w.stripe_customer_id
    left join public.whop_live_checkouts h on h.user_id=w.user_id and h.membership_id=w.membership_id
    where w.verified_at is not null and w.deletion_confirmed_at is null
      and (w.status in ('active','trialing') or (w.status in ('expired','completed','canceled') and w.access_until<=statement_timestamp()))
  union all
  select w.user_id,w.scope,w.created_at,w.period_end from public.whop_sandbox_accounts w
    where w.membership_status in ('active','trialing') and w.verified_at is not null
)
insert into public.pro_loyalty_periods
  select user_id,source,tstzmultirange(tstzrange(started,until_at,'[)'))
    from legacy where started<until_at and started<=statement_timestamp();

create function public.track_pro_loyalty() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  stamp timestamptz := statement_timestamp();
  member uuid := coalesce(new.user_id,old.user_id);
  provider text;
  finish timestamptz;
  window_end timestamptz;
begin
  if tg_table_name='pro_access_grants' then
    provider := 'grant';
    finish := coalesce(new.expires_at,'infinity');
  elsif tg_table_name='billing_accounts' then
    provider := coalesce(new.scope,old.scope);
    if new.status='active' and not new.risk_hold and new.deletion_confirmed_at is null then
      finish := greatest(case when new.active then new.period_end end,new.renewal_grace_until);
    end if;
  elsif tg_table_name='whop_live_accounts' then
    provider := 'whop';
    if new.status in ('active','trialing') and new.deletion_confirmed_at is null then
      finish := greatest(new.access_until,case when new.status='active' and not new.cancel_at_period_end then new.renewal_grace_until end);
    end if;
  else
    provider := coalesce(new.scope,old.scope);
    if new.membership_status in ('active','trialing') then finish := new.period_end; end if;
  end if;
  -- Remove only future entitlement on early termination. Natural expiration
  -- is already represented by the finite upper bound, even without a webhook.
  if tg_op='DELETE' or finish is null or finish<=stamp then
    window_end := case when tg_op='DELETE' then stamp else coalesce(finish,stamp) end;
    update public.pro_loyalty_periods
      set coverage=coverage * tstzmultirange(tstzrange(null,greatest(window_end,(select max(lower(r)) from unnest(coverage) r)),'[)'))
      where user_id=member and source=provider and coverage @> stamp;
  else
    -- Replace the scheduled end, preserving the past. Adjacent ranges merge
    -- automatically, so cancellation at term and renewal keep the streak.
    insert into public.pro_loyalty_periods as p (user_id,source,coverage)
      values(member,provider,tstzmultirange(tstzrange(stamp,finish,'[)')))
      on conflict (user_id,source) do update
      set coverage=(p.coverage * tstzmultirange(tstzrange(null,stamp,'[)'))) + excluded.coverage
      where upper(p.coverage) is distinct from finish;
  end if;
  return null;
end $$;
revoke all on function public.track_pro_loyalty() from public, anon, authenticated;
create trigger pro_loyalty after insert or delete or update of period_end, active, status, renewal_grace_until,risk_hold,deletion_confirmed_at
  on public.billing_accounts for each row execute function public.track_pro_loyalty();
create trigger pro_loyalty after insert or delete or update of access_until, status, renewal_grace_until,cancel_at_period_end,deletion_confirmed_at
  on public.whop_live_accounts for each row execute function public.track_pro_loyalty();
create trigger pro_loyalty after insert or delete or update of period_end, membership_status
  on public.whop_sandbox_accounts for each row execute function public.track_pro_loyalty();
create trigger pro_loyalty after insert or delete or update of expires_at
  on public.pro_access_grants for each row execute function public.track_pro_loyalty();

-- Pool overlapping sources before counting. Each continuous spell accrues
-- months on its own UTC anniversary (31 Jan -> 28/29 Feb). Sum fractions
-- before rounding down, so a pause never discards part of a month.
create function public.pro_loyalty_months(p_user uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  with combined as (
    select range_agg(p.coverage) as spans
    from public.pro_loyalty_periods p
    where p.user_id=p_user and (p.source in ('grant','whop') or exists (
      select 1 from public.billing_entitlement_config c where c.singleton
      and ((c.enabled and c.scope=p.source) or c.whop_sandbox_scope=p.source)
    ))
  ), dates as (
    select lower(r) at time zone 'UTC' as started,
      least(upper(r),statement_timestamp()) at time zone 'UTC' as stopped,
      r @> statement_timestamp() as current_run
    from combined, lateral unnest(spans) r where lower(r)<=statement_timestamp()
  ), elapsed as (
    select *, ((extract(year from stopped)-extract(year from started))*12+
      extract(month from stopped)-extract(month from started))::int as n from dates
  ), completed as (
    select *, n - (started+make_interval(months=>n)>stopped)::int as months from elapsed
  ), anniversaries as (
    select *,started+make_interval(months=>months) as last_month,
      started+make_interval(months=>months+1) as next_month from completed
  )
  select jsonb_build_object(
    'proMonths',coalesce(floor(sum(months + extract(epoch from stopped-last_month) /
      extract(epoch from next_month-last_month)))::int,0),
    'proStreak',coalesce(max(months) filter(where current_run),0))
  from anniversaries;
$$;
revoke all on function public.pro_loyalty_months(uuid) from public,anon,authenticated;

-- No row means the newest unlocked badge is displayed automatically.
-- Keep a manual choice across a lapse without granting access to the badge.
create table public.pro_badge_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  badge_month smallint not null check (badge_month between 0 and 12)
);
alter table public.pro_badge_preferences enable row level security;
revoke all on public.pro_badge_preferences from public, anon, authenticated, service_role;

create function public.equip_pro_badge(p_month integer) returns integer
language plpgsql volatile security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
begin
  perform public.assert_player_not_banned();
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('account-deletion:' || player::text,0));
  if not public.billing_has_game_pro(player) then raise exception 'PRO_REQUIRED'; end if;
  if p_month is null then
    delete from public.pro_badge_preferences where user_id=player;
  else
    if p_month not between 0 and 12 or p_month > (public.pro_loyalty_months(player)->>'proMonths')::integer then
      raise exception 'PRO_BADGE_LOCKED';
    end if;
    insert into public.pro_badge_preferences(user_id,badge_month) values(player,p_month)
      on conflict (user_id) do update set badge_month=excluded.badge_month;
  end if;
  return p_month;
end $$;
revoke all on function public.equip_pro_badge(integer) from public, anon, authenticated, service_role;
grant execute on function public.equip_pro_badge(integer) to authenticated;


create or replace function public.billing_profile_cosmetics(p_user uuid) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('active', paid, 'style', case when paid then
    coalesce((select style from public.profile_customizations where user_id = p_user), '{}'::jsonb)
    else '{}'::jsonb end,
    'titleId', coalesce((select title_id from public.player_equipped_titles where user_id = p_user), 'collector'))
    || loyalty.info
    || coalesce((select jsonb_build_object('proBadgeMonth',badge_month)
       from public.pro_badge_preferences
       where user_id=p_user and badge_month <= (loyalty.info->>'proMonths')::integer),'{}'::jsonb)
  from (select public.billing_has_game_pro(p_user) paid) membership
  cross join lateral (
    select case when paid then public.pro_loyalty_months(p_user) else '{}'::jsonb end as info offset 0
  ) loyalty;
$$;

-- Preserve all existing auction access checks. Resolve each bidder only once,
-- even when they have several bids. Do not expose hidden sellers.
do $$
declare
  original text := pg_get_functiondef('public.get_auction(uuid)'::regprocedure);
  updated text;
begin
  updated := replace(original,'''sellerAvatarUrl'',p.avatar_url,',
    '''sellerAvatarUrl'',p.avatar_url,''sellerProMonths'',seller_badge.info->''proMonths'',''sellerProStreak'',seller_badge.info->''proStreak'',''sellerProBadgeMonth'',seller_badge.info->''proBadgeMonth'',');
  if updated=original then raise exception 'Missing auction seller projection'; end if;
  original:=updated;
  updated:=replace(original,'where a.id=p_auction_id',
    'left join lateral (
       select case when not a.is_black_market and p.user_id is not null then public.billing_profile_cosmetics(p.user_id) end as info offset 0
     ) seller_badge on true where a.id=p_auction_id');
  if updated=original then raise exception 'Missing auction seller join'; end if;
  original:=updated;
  updated:=replace(original,'''avatarUrl'',bp.avatar_url,',
    '''avatarUrl'',bp.avatar_url,''proMonths'',loyal.info->''proMonths'',''proStreak'',loyal.info->''proStreak'',''proBadgeMonth'',loyal.info->''proBadgeMonth'',');
  if updated=original then raise exception 'Missing auction bid projection'; end if;
  original:=updated;
  updated:=replace(original,'where b.auction_id=a.id)) into result',
    'left join (
       select ids.bidder_id,public.billing_profile_cosmetics(ids.bidder_id) as info
       from (select distinct bidder_id from public.bids where auction_id=p_auction_id) ids
     ) loyal on loyal.bidder_id=bp.user_id where b.auction_id=a.id)) into result');
  if updated=original then raise exception 'Missing auction bid join'; end if;
  execute updated;
end $$;
commit;

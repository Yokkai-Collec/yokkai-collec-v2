begin;

-- Keep tenure on the private billing mirrors. A checkout alone never grants
-- membership. Historical checkouts are a fallback for pre-migration members.
alter table public.billing_accounts add column loyalty_started_at timestamptz;
alter table public.whop_live_accounts add column loyalty_started_at timestamptz;
alter table public.whop_sandbox_accounts add column loyalty_started_at timestamptz;
alter table public.pro_access_grants add column loyalty_started_at timestamptz;

-- Freeze the best known legacy date before the next provider refresh
-- overwrites the verification or checkout timestamp.
update public.billing_accounts
  set loyalty_started_at=coalesce(checkout_started_at,created_at)
  where status='active' and greatest(period_end,renewal_grace_until)>statement_timestamp();
update public.whop_live_accounts w
  set loyalty_started_at=coalesce(
    (select b.loyalty_started_at from public.billing_accounts b
      where b.user_id=w.user_id and b.stripe_customer_id=w.stripe_customer_id),
    (select h.created_at from public.whop_live_checkouts h
      where h.user_id=w.user_id and h.membership_id=w.membership_id),
    (select coalesce(b.checkout_started_at,b.created_at) from public.billing_accounts b
      where b.user_id=w.user_id and b.stripe_customer_id=w.stripe_customer_id),
    w.verified_at,statement_timestamp())
  where w.status in ('active','trialing') and greatest(w.access_until,w.renewal_grace_until)>statement_timestamp();

create function public.track_pro_loyalty_start() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  stamp timestamptz := statement_timestamp();
  previous_end timestamptz;
  new_end timestamptz;
  eligible boolean;
begin
  if tg_table_name = 'pro_access_grants' then
    new_end := coalesce(new.expires_at,'infinity');
    previous_end := coalesce(old.expires_at,'infinity');
    eligible := true;
  elsif tg_table_name = 'billing_accounts' then
    new_end := greatest(new.period_end,new.renewal_grace_until);
    previous_end := greatest(old.period_end,old.renewal_grace_until);
    eligible := new.status='active' and (new.active or new.renewal_grace_until>stamp);
  elsif tg_table_name = 'whop_live_accounts' then
    new_end := greatest(new.access_until,new.renewal_grace_until);
    previous_end := greatest(old.access_until,old.renewal_grace_until);
    eligible := new.status in ('active','trialing');
  else
    new_end := new.period_end;
    previous_end := old.period_end;
    eligible := new.membership_status in ('active','trialing');
  end if;
  -- Routine verification, cancellation at term and renewal grace preserve
  -- the anchor. Start again only on activation after a coverage gap.
  if eligible and new_end>stamp and
     (tg_op='INSERT' or previous_end is null or previous_end<stamp) then
    new.loyalty_started_at := stamp;
    if tg_table_name='whop_live_accounts' then
      select coalesce(b.loyalty_started_at,b.checkout_started_at,b.created_at,stamp)
        into new.loyalty_started_at from public.billing_accounts b
        where b.user_id=new.user_id and b.stripe_customer_id=new.stripe_customer_id
          and new.stripe_paid_until>=stamp;
      new.loyalty_started_at := coalesce(new.loyalty_started_at,stamp);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.track_pro_loyalty_start() from public, anon, authenticated;

create trigger pro_loyalty_start before insert or update of period_end, active, status, renewal_grace_until
  on public.billing_accounts for each row execute function public.track_pro_loyalty_start();
create trigger pro_loyalty_start before insert or update of access_until, status, renewal_grace_until
  on public.whop_live_accounts for each row execute function public.track_pro_loyalty_start();
create trigger pro_loyalty_start before insert or update of period_end, membership_status
  on public.whop_sandbox_accounts for each row execute function public.track_pro_loyalty_start();
create trigger pro_loyalty_start before insert or update of expires_at
  on public.pro_access_grants for each row execute function public.track_pro_loyalty_start();

-- Only the number of completed calendar months is public. Calculate each
-- anniversary from the original day, including 31 Jan -> 28/29 Feb.
create function public.pro_loyalty_months(p_user uuid) returns integer
language sql stable security invoker set search_path = '' as $$
  with starts as (
    select coalesce(g.loyalty_started_at,g.created_at) as since
      from public.pro_access_grants g where g.user_id=p_user
      and (g.expires_at is null or g.expires_at>statement_timestamp())
    union all
    select coalesce(b.loyalty_started_at,b.checkout_started_at,b.created_at)
      from public.billing_accounts b join public.billing_entitlement_config c on c.scope=b.scope
      where c.singleton and c.enabled and b.user_id=p_user and b.status='active'
        and not b.risk_hold and b.deletion_confirmed_at is null
        and ((b.active and b.period_end>statement_timestamp()) or b.renewal_grace_until>statement_timestamp())
        and b.verified_at between statement_timestamp()-interval '15 minutes' and clock_timestamp()
    union all
    select coalesce(w.loyalty_started_at,b.loyalty_started_at,b.checkout_started_at,b.created_at,h.created_at,w.verified_at)
      from public.whop_live_accounts w
      left join public.billing_accounts b on b.user_id=w.user_id and b.stripe_customer_id=w.stripe_customer_id
      left join public.whop_live_checkouts h on h.user_id=w.user_id and h.membership_id=w.membership_id
      where w.user_id=p_user and w.status in ('active','trialing') and w.deletion_confirmed_at is null
        and (w.stripe_paid_until<=statement_timestamp() or not coalesce(b.risk_hold,false))
        and (w.access_until>statement_timestamp() or (w.status='active' and not w.cancel_at_period_end and w.renewal_grace_until>statement_timestamp()))
        and w.verified_at between statement_timestamp()-interval '15 minutes' and clock_timestamp()
    union all
    select coalesce(w.loyalty_started_at,w.created_at)
      from public.whop_sandbox_accounts w join public.billing_entitlement_config c on c.whop_sandbox_scope=w.scope
      where c.singleton and w.user_id=p_user and w.membership_status in ('active','trialing')
        and w.period_end>statement_timestamp() and w.verified_at between statement_timestamp()-interval '15 minutes' and clock_timestamp()
  ), dates as (
    select min(since) at time zone 'UTC' as started, statement_timestamp() at time zone 'UTC' as today from starts
  ), elapsed as (
    select *, ((extract(year from today)-extract(year from started))*12+
      extract(month from today)-extract(month from started))::int as n from dates
  )
  select greatest(0,n - (started+make_interval(months=>n)>today)::int) from elapsed;
$$;
revoke all on function public.pro_loyalty_months(uuid) from public,anon,authenticated;

create or replace function public.billing_profile_cosmetics(p_user uuid) returns jsonb
language sql volatile security definer set search_path = '' as $$
  select jsonb_build_object('active', paid, 'style', case when paid then
    coalesce((select style from public.profile_customizations where user_id = p_user), '{}'::jsonb)
    else '{}'::jsonb end,
    'titleId', coalesce((select title_id from public.player_equipped_titles where user_id = p_user), 'collector'))
    || case when paid then jsonb_build_object('proMonths',public.pro_loyalty_months(p_user)) else '{}'::jsonb end
  from (select public.billing_has_game_pro(p_user) paid) membership;
$$;

-- Preserve all existing auction access checks. Resolve each bidder only once,
-- even when they have several bids. Do not expose hidden sellers.
do $$
declare
  original text := pg_get_functiondef('public.get_auction(uuid)'::regprocedure);
  updated text;
begin
  updated := replace(original,'''sellerAvatarUrl'',p.avatar_url,',
    '''sellerAvatarUrl'',p.avatar_url,''sellerProMonths'',case when not a.is_black_market and p.user_id is not null then public.billing_profile_cosmetics(p.user_id)->''proMonths'' end,');
  if updated=original then raise exception 'Missing auction seller projection'; end if;
  original:=updated;
  updated:=replace(original,'''avatarUrl'',bp.avatar_url,',
    '''avatarUrl'',bp.avatar_url,''proMonths'',loyal.months,');
  if updated=original then raise exception 'Missing auction bid projection'; end if;
  original:=updated;
  updated:=replace(original,'where b.auction_id=a.id)) into result',
    'left join (
       select ids.bidder_id,public.billing_profile_cosmetics(ids.bidder_id)->''proMonths'' as months
       from (select distinct bidder_id from public.bids where auction_id=p_auction_id) ids
     ) loyal on loyal.bidder_id=bp.user_id where b.auction_id=a.id)) into result');
  if updated=original then raise exception 'Missing auction bid join'; end if;
  execute updated;
end $$;
commit;

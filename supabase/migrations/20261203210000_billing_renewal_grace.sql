begin;

-- A grace period grants temporary game access without recording an unpaid
-- renewal as paid or making it eligible for the Stripe-to-Whop paid bridge.
alter table public.billing_accounts
  add column renewal_grace_until timestamptz,
  add column renewal_blocked_invoice_id text check (renewal_blocked_invoice_id ~ '^in_[A-Za-z0-9]+$');
alter table public.whop_live_accounts
  add column paid_period_end timestamptz,
  add column renewal_grace_until timestamptz;

create or replace function public.billing_save(
  p_id uuid, p_token uuid, p_customer text, p_checkout text, p_rotate boolean,
  p_state jsonb, p_event text, p_hold boolean, p_prepare_customer boolean, p_prepare_checkout boolean
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  a public.billing_accounts;
  grace_deadline timestamptz;
begin
  select * into a from public.billing_accounts where id=p_id and lease_token=p_token and lease_until>clock_timestamp() for update;
  if a.id is null then raise exception 'BILLING_LEASE_LOST'; end if;
  if p_customer is not null and a.stripe_customer_id is not null and a.stripe_customer_id<>p_customer then
    raise exception 'BILLING_CUSTOMER_MISMATCH';
  end if;
  if p_state is not null and (jsonb_typeof(p_state)<>'object'
    or not (p_state ?& array['active','status','endsAt','cancelAtPeriodEnd'])
    or jsonb_typeof(p_state->'active')<>'boolean'
    or jsonb_typeof(p_state->'cancelAtPeriodEnd')<>'boolean'
    or jsonb_typeof(p_state->'status')<>'string') then
    raise exception 'BILLING_INVALID_STATE';
  end if;
  if p_state ? 'renewalGraceUntil' then
    if jsonb_typeof(p_state->'renewalGraceUntil')<>'number'
      or p_state->>'status'<>'active'
      or (p_state->>'active')::boolean
      or (p_state->>'cancelAtPeriodEnd')::boolean
      or coalesce(p_customer,a.stripe_customer_id) is null then
      raise exception 'BILLING_INVALID_STATE';
    end if;
    grace_deadline:=to_timestamp((p_state->>'renewalGraceUntil')::double precision);
    if grace_deadline>clock_timestamp()+interval '2 hours'
      or (p_state->>'endsAt') is null
      or (grace_deadline>=to_timestamp((p_state->>'endsAt')::double precision)
        and grace_deadline<>to_timestamp((p_state->>'endsAt')::double precision)+interval '2 hours') then
      raise exception 'BILLING_INVALID_STATE';
    end if;
  elsif p_state->'renewalScheduled'='true'::jsonb then
    if p_state->>'status'<>'active' or not (p_state->>'active')::boolean
      or (p_state->>'cancelAtPeriodEnd')::boolean or (p_state->>'endsAt') is null then
      raise exception 'BILLING_INVALID_STATE';
    end if;
    grace_deadline:=to_timestamp((p_state->>'endsAt')::double precision)+interval '2 hours';
  end if;
  update public.billing_accounts set
    stripe_customer_id=coalesce(p_customer,stripe_customer_id),
    checkout_id=case when p_rotate then null else coalesce(p_checkout,checkout_id) end,
    checkout_nonce=case when p_rotate then gen_random_uuid() else checkout_nonce end,
    customer_started_at=case when p_prepare_customer then coalesce(customer_started_at,clock_timestamp()) else customer_started_at end,
    checkout_started_at=case when p_rotate then null when p_prepare_checkout then coalesce(checkout_started_at,clock_timestamp()) else checkout_started_at end,
    risk_hold=risk_hold or p_hold,
    active=case when risk_hold or p_hold then false when p_state is not null then (p_state->>'active')::boolean else active end,
    status=case when p_state is not null then p_state->>'status' else status end,
    period_end=case when p_state is not null then to_timestamp((p_state->>'endsAt')::double precision) else period_end end,
    renewal_grace_until=case when risk_hold or p_hold then null when p_state is not null then grace_deadline else renewal_grace_until end,
    renewal_blocked_invoice_id=case
      when p_state->>'failedRenewalInvoice' is not null then p_state->>'failedRenewalInvoice'
      else renewal_blocked_invoice_id end,
    cancel_at_period_end=case when p_state is not null then (p_state->>'cancelAtPeriodEnd')::boolean else cancel_at_period_end end,
    verified_at=case when p_state is not null then clock_timestamp() else verified_at end
  where id=a.id returning checkout_nonce into a.checkout_nonce;
  if p_event is not null then
    insert into public.billing_webhook_events(scope,event_id,account_id) values(a.scope,p_event,a.id) on conflict do nothing;
  end if;
  return a.checkout_nonce;
end;
$$;

create or replace function public.billing_has_pro(p_user uuid,p_scope text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from public.billing_accounts a
    where a.user_id=p_user and a.scope=p_scope and a.status='active'
      and not a.risk_hold and a.deletion_confirmed_at is null
      and (a.active and a.period_end>now() or a.renewal_grace_until>now())
      and a.verified_at>now()-interval '15 minutes'
  );
$$;

create or replace function public.billing_has_game_pro(p_user uuid) returns boolean
language sql volatile security definer set search_path = '' as $$
  select not exists (
    select 1 from public.account_deletion_log where user_id=p_user
  ) and (
    exists (
      select 1 from public.pro_access_grants g where g.user_id=p_user
        and (g.expires_at is null or g.expires_at>clock_timestamp())
    )
    or exists (
      select 1
      from public.billing_entitlement_config c
      join public.billing_accounts a on a.scope=c.scope and a.user_id=p_user
      where c.singleton and c.enabled and a.status='active'
        and not a.risk_hold and a.deletion_confirmed_at is null
        and (a.active and a.period_end>clock_timestamp() or a.renewal_grace_until>clock_timestamp())
        and a.verified_at>clock_timestamp()-interval '15 minutes'
        and a.verified_at<=clock_timestamp()
    )
    or exists (
      select 1
      from public.billing_entitlement_config c
      join public.whop_sandbox_accounts a on a.scope=c.whop_sandbox_scope and a.user_id=p_user
      where c.singleton and a.membership_status in ('trialing','active')
        and a.period_end>clock_timestamp()
        and a.verified_at>clock_timestamp()-interval '15 minutes'
        and a.verified_at<=clock_timestamp()
    )
    or exists (
      select 1 from public.whop_live_accounts a where a.user_id=p_user
        and a.status in ('trialing','active') and a.deletion_confirmed_at is null
        and (a.stripe_paid_until<=clock_timestamp() or not exists (
          select 1 from public.billing_accounts s
          where s.user_id=p_user and s.stripe_customer_id=a.stripe_customer_id and s.risk_hold
        ))
        and (a.access_until>clock_timestamp() or (
          a.status='active' and not a.cancel_at_period_end and a.renewal_grace_until>clock_timestamp()
        ))
        and a.verified_at>clock_timestamp()-interval '15 minutes'
        and a.verified_at<=clock_timestamp()
    )
  );
$$;

create function public.billing_save_whop_checkout_state(
  p_membership text,p_status text,p_access_until timestamptz,p_provider_updated_at timestamptz,
  p_verified_at timestamptz,p_cancel_at_period_end boolean,p_paid_period_end timestamptz,
  p_renewal_grace_until timestamptz
) returns void language plpgsql security definer set search_path='' as $$
declare
  previous public.whop_live_accounts;
  stamp timestamptz:=clock_timestamp();
begin
  if p_status is null or p_provider_updated_at is null or p_verified_at is null
    or p_cancel_at_period_end is null
    or p_verified_at>stamp+interval '30 seconds' or p_verified_at<stamp-interval '1 minute'
    or (p_access_until is not null and p_status not in ('trialing','active')) then
    raise exception 'BILLING_REVIEW_REQUIRED';
  end if;
  select * into previous from public.whop_live_accounts where membership_id=p_membership for update;
  if not found then raise exception 'BILLING_REVIEW_REQUIRED'; end if;
  if previous.deletion_confirmed_at is not null
    or previous.provider_updated_at>p_provider_updated_at
    or previous.verified_at>p_verified_at
    or exists(select 1 from public.account_deletion_log where user_id=previous.user_id) then return; end if;

  if p_renewal_grace_until is not null then
    if p_status<>'active' or p_cancel_at_period_end or p_paid_period_end is null
      or p_renewal_grace_until<>p_paid_period_end+interval '2 hours'
      or (p_access_until is not null and p_access_until is distinct from p_paid_period_end)
      or (p_access_until is null and (
        previous.paid_period_end is distinct from p_paid_period_end or p_paid_period_end>p_verified_at
      )) then
      raise exception 'BILLING_REVIEW_REQUIRED';
    end if;
  elsif p_paid_period_end is not null and (p_status<>'active' or p_paid_period_end is distinct from p_access_until) then
    raise exception 'BILLING_REVIEW_REQUIRED';
  end if;

  update public.whop_live_accounts set status=p_status,access_until=p_access_until,
    provider_updated_at=p_provider_updated_at,verified_at=least(stamp,p_verified_at),
    cancel_at_period_end=p_cancel_at_period_end,paid_period_end=p_paid_period_end,
    renewal_grace_until=p_renewal_grace_until
    where membership_id=p_membership;
  perform public.billing_sync_pack_timing(previous.user_id);
end;
$$;
revoke all on function public.billing_save_whop_checkout_state(text,text,timestamptz,timestamptz,timestamptz,boolean,timestamptz,timestamptz)
  from public,anon,authenticated;
grant execute on function public.billing_save_whop_checkout_state(text,text,timestamptz,timestamptz,timestamptz,boolean,timestamptz,timestamptz)
  to service_role;

-- Older application containers can still publish a verification. It clears
-- renewal-specific state so an older failed check cannot leave grace active.
create or replace function public.billing_save_whop_checkout_state(
  p_membership text,p_status text,p_access_until timestamptz,p_provider_updated_at timestamptz,
  p_verified_at timestamptz,p_cancel_at_period_end boolean
) returns void language plpgsql security definer set search_path='' as $$
begin
  perform public.billing_save_whop_checkout_state(
    p_membership,p_status,p_access_until,p_provider_updated_at,p_verified_at,p_cancel_at_period_end,null,null
  );
end;
$$;

notify pgrst, 'reload schema';
commit;

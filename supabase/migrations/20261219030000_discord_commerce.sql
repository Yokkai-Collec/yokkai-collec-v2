begin;
set local lock_timeout = '5s';

-- Keep the receipt and its anti-double-claim constraints even after unlinking.
alter table public.discord_reward_claims add column unlinked_at timestamptz;

create or replace function public.christmas_has_verified_discord(p_player uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from public.discord_reward_claims where user_id = p_player and unlinked_at is null);
$$;

-- Only accounts registered after activation have a row. Each verified source
-- owns its own flag so unlinking one never revokes the other or promotes it.
create table public.discord_commerce_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  oauth_valid boolean not null default false,
  verified_id text unique,
  validated boolean generated always as (oauth_valid or verified_id is not null) stored
);
alter table public.discord_commerce_status enable row level security;
revoke all on public.discord_commerce_status from public, anon, authenticated, service_role;

create function public.discord_old_enough(discord_id text, checked_at timestamptz)
returns boolean language sql immutable strict set search_path = '' as $$
  select case when discord_id ~ '^[1-9][0-9]{16,19}$' then
    (to_timestamp((floor(discord_id::numeric / 4194304) + 1420070400000)::double precision / 1000)
      at time zone 'UTC') + interval '6 months' < (checked_at at time zone 'UTC')
    else false end
$$;
revoke all on function public.discord_old_enough(text,timestamptz) from public, anon, authenticated, service_role;

-- The server alone can submit the identity obtained from Discord OAuth.
create function public.validate_discord_commerce(p_user_id uuid, p_discord_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_discord_id is null or not public.discord_old_enough(p_discord_id, statement_timestamp()) then
    return 'too-young';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('discord-link:' || p_discord_id, 0));
  if exists (select from auth.identities where provider = 'discord'
      and provider_id = p_discord_id and user_id <> p_user_id)
    or exists (select from public.discord_reward_claims where discord_id = p_discord_id
      and unlinked_at is null and user_id <> p_user_id) then
    return 'used';
  end if;
  update public.discord_commerce_status set verified_id = p_discord_id
    where user_id = p_user_id and not validated;
  if not found then return 'unchanged'; end if;
  return 'verified';
exception when unique_violation then return 'used';
end;
$$;
revoke all on function public.validate_discord_commerce(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.validate_discord_commerce(uuid,text) to service_role;
grant select(user_id, validated) on public.discord_commerce_status to authenticated;
create policy read_own_discord_status on public.discord_commerce_status
  for select to authenticated using (user_id = (select auth.uid()));

-- Each source enforces uniqueness internally. Serialize cross-provider
-- writes on the same Discord ID before consulting the other provider.
create function public.guard_discord_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_schema = 'auth' then
    if new.provider <> 'discord' then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended('discord-link:' || new.provider_id, 0));
    if exists (select from public.discord_commerce_status
      where verified_id = new.provider_id and user_id <> new.user_id)
      or exists (select from public.discord_reward_claims
      where discord_id = new.provider_id and user_id <> new.user_id and unlinked_at is null) then
      raise exception 'DISCORD_ALREADY_LINKED';
    end if;
  else
    if new.unlinked_at is not null then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended('discord-link:' || new.discord_id, 0));
    if exists (select from public.discord_commerce_status
      where verified_id = new.discord_id and user_id <> new.user_id)
      or exists (select from auth.identities
      where provider = 'discord' and provider_id = new.discord_id and user_id <> new.user_id) then
      -- claim_discord_reward treats a skipped insert as discord-used, without credit.
      if tg_op = 'INSERT' then return null; end if;
      raise exception 'DISCORD_ALREADY_LINKED';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_discord_link() from public, anon, authenticated, service_role;

create function public.sync_discord_commerce() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'users' then
    insert into public.discord_commerce_status(user_id) values(new.id);
  elsif tg_table_schema = 'auth' then
    if tg_op = 'UPDATE' and (old.provider, old.provider_id, old.user_id)
        is not distinct from (new.provider, new.provider_id, new.user_id) then return null; end if;
    if tg_op <> 'INSERT' and old.provider = 'discord' then
      update public.discord_commerce_status set oauth_valid = false where user_id = old.user_id;
    end if;
    if tg_op <> 'DELETE' and new.provider = 'discord' then
      update public.discord_commerce_status
        set oauth_valid = coalesce(public.discord_old_enough(new.provider_id, statement_timestamp()), false)
        where user_id = new.user_id;
    end if;
  end if;
  return null;
end;
$$;
revoke all on function public.sync_discord_commerce() from public, anon, authenticated, service_role;

do $$
begin
  -- Standalone schema replays have no Supabase Auth provider.
  if to_regclass('auth.identities') is not null then
    create trigger guard_discord_identity before insert or update of provider, provider_id, user_id
      on auth.identities for each row execute function public.guard_discord_link();
    create trigger guard_discord_reward before insert or update of discord_id, user_id, unlinked_at
      on public.discord_reward_claims for each row execute function public.guard_discord_link();

    update public.discord_reward_claims r set unlinked_at = statement_timestamp()
    from auth.identities i where i.provider = 'discord' and i.provider_id = r.discord_id
      and i.user_id <> r.user_id and r.unlinked_at is null;
    create trigger register_discord_commerce after insert on auth.users
      for each row execute function public.sync_discord_commerce();
    create trigger sync_discord_identity after insert or update of provider, provider_id, user_id or delete
      on auth.identities for each row execute function public.sync_discord_commerce();
  end if;
end;
$$;

create function public.guard_discord_commerce() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  participants uuid[];
  blocked uuid;
begin
  if tg_table_name = 'auctions' then
    if new.seller_id is null then return new; end if;
    participants := array[new.seller_id];
  else
    if tg_op = 'UPDATE' and new.status not in ('accepted','quarantined') then return new; end if;
    participants := array[new.from_user, new.to_user];
  end if;
  select user_id into blocked from public.discord_commerce_status
    where user_id = any(participants) and not validated
    order by (user_id = auth.uid()) desc limit 1;
  if found then
    if tg_table_name = 'trade_offers' and blocked is distinct from auth.uid() then
      raise exception 'DISCORD_COMMERCE_PARTNER';
    end if;
    raise exception 'DISCORD_COMMERCE_REQUIRED';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_discord_commerce() from public, anon, authenticated, service_role;

-- Instant sales also insert an auction. Bids, purchases and cancellations stay open.
create trigger guard_discord_sale before insert on public.auctions
  for each row execute function public.guard_discord_commerce();
create trigger guard_discord_trade before insert or update of status on public.trade_offers
  for each row execute function public.guard_discord_commerce();

commit;

begin;
set local lock_timeout = '5s';

-- Keep the receipt and its anti-double-claim constraints even after unlinking.
alter table public.discord_reward_claims add column unlinked_at timestamptz;

-- Christmas eligibility follows the historic receipt, not the current link.
-- Do not modify christmas_has_verified_discord or make packs claimable twice.

-- Every account has a row. Each verified source
-- owns its own flag so unlinking one never revokes the other or promotes it.
create table public.discord_commerce_status (
  user_id uuid primary key references auth.users(id) on delete cascade,
  oauth_valid boolean not null default false,
  oauth_validated_at timestamptz,
  verified_id text unique,
  verified_at timestamptz,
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
  perform pg_advisory_xact_lock(hashtextextended('discord-player:' || p_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('discord-link:' || p_discord_id, 0));
  if exists (select from auth.identities where provider = 'discord'
      and provider_id = p_discord_id and user_id <> p_user_id)
    or exists (select from public.discord_reward_claims where discord_id = p_discord_id
      and unlinked_at is null and user_id <> p_user_id) then
    return 'used';
  end if;
  -- A young sign-in identity may remain for login only. Never replace a
  -- qualifying sign-in or a different adult reward link with a second identity.
  if exists (select from public.discord_reward_claims r where r.user_id=p_user_id
      and r.unlinked_at is null and r.discord_id<>p_discord_id
      and public.discord_old_enough(r.discord_id, statement_timestamp())
      and not exists(select from auth.identities i where i.user_id=p_user_id
        and i.provider='discord' and i.provider_id=r.discord_id)) then
    return 'mismatch';
  end if;
  update public.discord_commerce_status set verified_id = p_discord_id,
    verified_at = clock_timestamp()
    where user_id = p_user_id and not validated;
  if not found then return 'unchanged'; end if;
  update public.discord_reward_claims r set unlinked_at=clock_timestamp()
    where r.user_id=p_user_id and r.discord_id<>p_discord_id and r.unlinked_at is null
      and not exists(select from auth.identities i where i.user_id=r.user_id
        and i.provider='discord' and i.provider_id=r.discord_id);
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
  perform pg_advisory_xact_lock(hashtextextended('discord-player:' || new.user_id::text, 0));
  if tg_table_schema = 'auth' then
    if new.provider <> 'discord' then return new; end if;
    if tg_op='UPDATE' and (old.provider, old.provider_id, old.user_id)
      is not distinct from (new.provider, new.provider_id, new.user_id) then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended('discord-link:' || new.provider_id, 0));
    if exists (select from public.discord_commerce_status
      where verified_id = new.provider_id and user_id <> new.user_id)
      or exists (select from public.discord_reward_claims
      where discord_id = new.provider_id and user_id <> new.user_id and unlinked_at is null) then
      raise exception 'DISCORD_ALREADY_LINKED';
    end if;
    -- An upsert runs BEFORE INSERT even when it only refreshes a login.
    -- Keep the existing login when another Discord verified commerce.
    if tg_op='INSERT' and exists (select from auth.identities
        where user_id=new.user_id and provider='discord' and provider_id=new.provider_id)
    then return new; end if;
    if exists (select from auth.identities where user_id=new.user_id and provider='discord'
        and provider_id<>new.provider_id)
      or exists (select from public.discord_commerce_status where user_id=new.user_id
        and verified_id<>new.provider_id)
      or exists (select from public.discord_reward_claims where user_id=new.user_id
        and discord_id<>new.provider_id and unlinked_at is null) then
      raise exception 'DISCORD_LINK_MISMATCH';
    end if;
  else
    if new.unlinked_at is not null then return new; end if;
    if exists(select from public.discord_commerce_status where user_id=new.user_id and verified_id<>new.discord_id)
      or exists(select from auth.identities i where i.user_id=new.user_id and i.provider='discord'
        and i.provider_id<>new.discord_id and not exists(select from public.discord_commerce_status
          where user_id=new.user_id and verified_id=new.discord_id and not oauth_valid)) then
      raise exception 'DISCORD_LINK_MISMATCH';
    end if;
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
      update public.discord_commerce_status set oauth_valid = false, oauth_validated_at = null where user_id = old.user_id;
    end if;
    if tg_op <> 'DELETE' and new.provider = 'discord' then
      update public.discord_commerce_status
        set oauth_valid = coalesce(public.discord_old_enough(new.provider_id, statement_timestamp()), false),
            oauth_validated_at = case when public.discord_old_enough(new.provider_id, statement_timestamp())
              then clock_timestamp() end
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
    from auth.identities i where i.provider = 'discord' and r.unlinked_at is null
      and ((i.provider_id = r.discord_id and i.user_id <> r.user_id)
        or (i.user_id=r.user_id and i.provider_id<>r.discord_id));
    create trigger register_discord_commerce after insert on auth.users
      for each row execute function public.sync_discord_commerce();
    create trigger sync_discord_identity after insert or update of provider, provider_id, user_id or delete
      on auth.identities for each row execute function public.sync_discord_commerce();

    -- One-time verification of existing accounts after resolving conflicting
    -- receipts in favour of sign-in. Future gift claims never grant commerce.
    -- The registration trigger above also serializes concurrent signups.
    insert into public.discord_commerce_status
      (user_id, oauth_valid, oauth_validated_at, verified_id, verified_at)
    select u.id, i.user_id is not null,
      case when i.user_id is not null then statement_timestamp() end,
      r.discord_id, case when r.discord_id is not null then statement_timestamp() end
    from auth.users u
    left join auth.identities i on i.user_id=u.id and i.provider='discord'
      and public.discord_old_enough(i.provider_id, statement_timestamp())
    left join public.discord_reward_claims r on r.user_id=u.id
      and i.user_id is null and r.unlinked_at is null
      and public.discord_old_enough(r.discord_id, statement_timestamp());
  end if;
end;
$$;

create function public.guard_discord_commerce() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  participants uuid[];
  member record;
begin
  if tg_table_name = 'auctions' then
    -- A listing or funded buy request may predate verification. Check only
    -- the player making a new commitment, including raising their own bid.
    if tg_op='UPDATE' then
      if new.buyer_id is null or (new.buyer_id is not distinct from old.buyer_id
        and new.current_price <= old.current_price) then return new; end if;
      participants := array[new.buyer_id];
    elsif new.buy_request_id is not null then
      participants := array[new.seller_id];
    else
      participants := array[new.seller_id,new.buyer_id];
    end if;
  elsif tg_table_name = 'market_requests' then
    if new.status <> 'open' then return new; end if;
    participants := array[new.buyer_id];
  else
    if tg_op = 'UPDATE' and (old.status='quarantined'
      or new.status not in ('accepted','quarantined')) then return new; end if;
    participants := array[new.from_user, new.to_user];
  end if;
  -- Keep permission stable through settlement, including simultaneous unlink.
  for member in select user_id,validated from public.discord_commerce_status
    where user_id=any(participants) order by user_id for share
  loop
    if not member.validated then
      if tg_table_name='trade_offers' and member.user_id is distinct from auth.uid() then
        raise exception 'DISCORD_COMMERCE_PARTNER';
      end if;
      raise exception 'DISCORD_COMMERCE_REQUIRED';
    end if;
  end loop;
  return new;
end;
$$;
revoke all on function public.guard_discord_commerce() from public, anon, authenticated, service_role;

-- Covers regular, mystery and black market bids, and immediate sales.
create trigger guard_discord_request before insert or update of price, expires_at, status
  on public.market_requests for each row execute function public.guard_discord_commerce();
create trigger guard_discord_sale before insert or update of buyer_id,current_price on public.auctions
  for each row execute function public.guard_discord_commerce();
create trigger guard_discord_trade before insert or update of status on public.trade_offers
  for each row execute function public.guard_discord_commerce();

-- When a user loses their last qualifying login, check commitments after
-- locking the status row. Cancellation, refunds and account deletion stay possible.
create function public.guard_discord_unlink() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists(select from auth.users where id=old.user_id) and (
    exists(select from public.auctions where status='active'
      and (seller_id=old.user_id or buyer_id=old.user_id))
    or exists(select from public.market_requests where status='open' and buyer_id=old.user_id)
    or exists(select from public.trade_offers where status='quarantined'
      and (from_user=old.user_id or to_user=old.user_id))
  ) then raise exception 'DISCORD_COMMERCE_IN_PROGRESS'; end if;
  return new;
end;
$$;
revoke all on function public.guard_discord_unlink() from public, anon, authenticated, service_role;
create trigger guard_discord_unlink after update on public.discord_commerce_status
  for each row when (old.validated and not new.validated)
  execute function public.guard_discord_unlink();

-- Preserve the existing visibility rules, eligibility checks and admin guard.
-- Patch both the live paths and the batched market supply hints.
do $patch$
declare
  item record;
  original text;
  updated text;
begin
  for item in select * from (values
    ('public.reserve_market_request(uuid,integer,uuid,boolean,boolean,text)',
      'perform public.lock_market_request_accounts(array[player]);',
      $sql$if exists(select from public.discord_commerce_status where user_id=player and not validated) then
         raise exception 'DISCORD_COMMERCE_REQUIRED';
       end if;
       perform public.lock_market_request_accounts(array[player]);$sql$),
    ('public.get_trade_context_compact(uuid)', 'with eligible as materialized (',
      $sql$if exists(select from public.discord_commerce_status where user_id=player_id and not validated) then
         raise exception 'DISCORD_COMMERCE_REQUIRED';
       elsif exists(select from public.discord_commerce_status where user_id=p_friend_id and not validated) then
         raise exception 'DISCORD_COMMERCE_PARTNER';
       end if;
       with eligible as materialized ($sql$),
    ('public.market_request_copy_eligible(public.user_cards)',
      'return not p_copy.is_locked',
      'return not p_copy.is_locked and not exists(select from public.discord_commerce_status where user_id=p_copy.user_id and not validated)'),
    ('public.market_request_has_unlocked_copy(uuid,uuid,public.card_rarity,boolean,boolean)',
      'and not u.is_locked',
      'and not u.is_locked and not exists(select from public.discord_commerce_status where user_id=u.user_id and not validated)'),
    ('public.request_visible_sellers(uuid[])',
      'where u.id=any(ids)',
      'where u.id=any(ids) and not exists(select from public.discord_commerce_status where user_id=u.id and not validated)'),
    ('public.admin_get_player(uuid)', 'return result;',
      $sql$return result || jsonb_build_object('discordCommerce',coalesce((
        select jsonb_build_object(
          'method',case when s.verified_id is not null then 'verification'
            when s.oauth_valid then 'login' else 'pending' end,
          'validatedAt',coalesce(s.verified_at,s.oauth_validated_at)
        ) from public.discord_commerce_status s where s.user_id=p_user_id
      ),jsonb_build_object('method','pending')));$sql$)
  ) as patches(signature, before_sql, after_sql)
  loop
    original:=pg_get_functiondef(item.signature::regprocedure);
    updated:=replace(original,item.before_sql,item.after_sql);
    if original=updated then raise exception 'Unexpected definition for %', item.signature; end if;
    execute updated;
  end loop;
end;
$patch$;

commit;

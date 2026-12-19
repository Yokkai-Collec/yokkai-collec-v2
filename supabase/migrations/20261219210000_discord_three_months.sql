begin;
set local lock_timeout = '3s';

-- Three calendar months in UTC, inclusive. Keep all existing link and reward guards.
create or replace function public.discord_old_enough(discord_id text, checked_at timestamptz)
returns boolean language sql immutable strict set search_path = '' as $$
  select case when discord_id ~ '^[1-9][0-9]{16,19}$' then
    (to_timestamp((floor(discord_id::numeric / 4194304) + 1420070400000)::double precision / 1000)
      at time zone 'UTC') + interval '3 months' <= (checked_at at time zone 'UTC')
    else false end
$$;

-- Only the database operator can set a deadline. No default, grant or client RPC.
alter table public.discord_reward_claims add column commerce_age_exception_until timestamptz;

-- The server alone can submit the identity obtained from Discord OAuth.
create or replace function public.validate_discord_commerce(p_user_id uuid, p_discord_id text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if p_discord_id is null then
    return 'too-young';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('discord-player:' || p_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('discord-link:' || p_discord_id, 0));
  -- A time-limited exception belongs only to an active, previously verified
  -- receipt. The callback still proves control and all ownership checks apply.
  if not public.discord_old_enough(p_discord_id, statement_timestamp())
    and not exists (
      select from public.discord_reward_claims r
      where r.user_id=p_user_id and r.discord_id=p_discord_id
        and r.unlinked_at is null and r.commerce_age_exception_until > statement_timestamp()
    ) then
    return 'too-young';
  end if;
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
  update public.discord_reward_claims set commerce_age_exception_until=null
    where user_id=p_user_id and commerce_age_exception_until is not null;
  return 'verified';
exception when unique_violation then return 'used';
end;
$$;

commit;

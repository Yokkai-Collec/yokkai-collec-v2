begin;
set local lock_timeout='5s';

-- Enable only after deploying the client, Siteverify credentials and the
-- independent PACK_*_REVIEW detector. No review events means no challenge.
create table public.pack_verification_policy (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into public.pack_verification_policy default values;

create table public.pack_verifications (
  player uuid primary key references auth.users(id) on delete cascade,
  session_id uuid not null,
  kind text not null check(kind in ('regular','gold','decision','tree-ssr','christmas','blackout','sunset')),
  challenge uuid not null,
  issued_at timestamptz not null,
  submitted boolean not null default false,
  approved_until timestamptz,
  used_in bigint,
  next_check timestamptz,
  checked_score integer
);
alter table public.pack_verification_policy enable row level security;
alter table public.pack_verifications enable row level security;
revoke all on public.pack_verification_policy,public.pack_verifications from public,anon,authenticated,service_role;

create function public.pack_review_priority(p_player uuid)
returns integer language sql stable set search_path='' as $$
  select case when public.anticheat_account_exempt(p_player) then 0 else coalesce(max(
    case when e.metadata->>'reviewScore' ~ '^(100|[1-9]?[0-9])$'
         then (e.metadata->>'reviewScore')::integer end
  ),0) end
  from public.anticheat_events e
  where e.event_type='anticheat_operational_alert'
    and e.metadata->>'category' in ('PACK_AUTOMATION_REVIEW','PACK_SYNC_REVIEW')
    and (e.actor_user_id=p_player or e.counterparty_user_id=p_player)
    and e.occurred_at between now()-interval '24 hours' and now()
$$;
revoke all on function public.pack_review_priority(uuid) from public,anon,authenticated,service_role;

-- The server derives both identities from verified Supabase claims. Reserve
-- the nonce before Siteverify so parallel requests cannot reuse a token.
create function public.pack_verification_step(
  p_player uuid,p_session uuid,p_kind text,p_step text,p_challenge uuid
) returns uuid language plpgsql security definer set search_path='' as $$
declare ref uuid; stamp timestamptz:=clock_timestamp();
begin
  if p_session is null or p_player is null or not exists(
    select from public.pack_verification_policy where enabled
  ) then return null;end if;
  if p_step='start' and p_challenge is null then
    if public.pack_review_priority(p_player)<60 then return null;end if;
    insert into public.pack_verifications as v(player,session_id,kind,challenge,issued_at)
      values(p_player,p_session,p_kind,gen_random_uuid(),stamp)
    on conflict(player) do update set session_id=p_session,kind=p_kind,
      issued_at=stamp,challenge=excluded.challenge,submitted=false,approved_until=null,
      next_check=case when v.session_id=p_session then v.next_check end
      where v.issued_at<=stamp-interval '5 seconds'
    returning challenge into ref;
  elsif p_step='submit' then
    update public.pack_verifications set submitted=true
      where player=p_player and session_id=p_session and kind=p_kind and challenge=p_challenge
        and not submitted and issued_at>stamp-interval '5 minutes'
      returning challenge into ref;
  elsif p_step='approve' then
    update public.pack_verifications set approved_until=stamp+interval '90 seconds'
      where player=p_player and session_id=p_session and kind=p_kind and challenge=p_challenge
        and submitted and approved_until is null and issued_at>stamp-interval '5 minutes'
      returning challenge into ref;
  end if;
  return ref;
end $$;
revoke all on function public.pack_verification_step(uuid,uuid,text,text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.pack_verification_step(uuid,uuid,text,text,uuid) to service_role;

-- Invoked only inside existing owner-executed draws. Consume in the same
-- transaction as rewards. A failed draw rolls back consumption as well.
create function public.require_pack_verification(p_kind text)
returns void language plpgsql set search_path='' as $$
declare
  player_id uuid:=auth.uid();
  score integer;
  sid uuid;
  v public.pack_verifications%rowtype;
begin
  if player_id is null or not exists(select from public.pack_verification_policy where enabled)
    then return;end if;
  score:=public.pack_review_priority(player_id);
  if score<60 then return;end if;
  sid:=nullif(nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'session_id','')::uuid;
  select * into v from public.pack_verifications where player=player_id and session_id=sid for update;
  if not found then raise exception 'PACK_VERIFICATION_REQUIRED';end if;
  -- x5/x10 perform multiple draws inside the one authenticated RPC.
  if v.used_in=txid_current() and v.kind=p_kind then return;end if;
  if v.next_check>clock_timestamp() and v.checked_score>=score then return;end if;
  if v.kind<>p_kind or v.approved_until is null or v.approved_until<=clock_timestamp()
    then raise exception 'PACK_VERIFICATION_REQUIRED';end if;
  update public.pack_verifications set used_in=txid_current(),approved_until='-infinity',
    checked_score=score,next_check=case
      when score>=90 then null
      when score>=75 then clock_timestamp()+interval '15 minutes'+random()*interval '10 minutes'
      else clock_timestamp()+interval '50 minutes'+random()*interval '20 minutes' end
    where player=player_id;
end $$;
revoke all on function public.require_pack_verification(text) from public,anon,authenticated,service_role;

-- Guard the shared draw implementations before inventory, currency or pity
-- mutations, including direct authenticated calls and seasonal wrappers.
do $draws$
declare item record; f text; anchor constant text:='perform public.assert_player_not_banned();';
begin
  for item in select * from (values
    ('public.open_regular_pack_for_kind(boolean,integer)'::regprocedure,
     $kind$case when p_gold then 'gold' when p_tree_ssrs>0 then 'tree-ssr' else 'regular' end$kind$),
    ('public.open_decision_pack()'::regprocedure,'''decision'''),
    ('public.open_christmas_booster(uuid)'::regprocedure,'''christmas'''),
    ('public.open_blackout_booster(uuid)'::regprocedure,'''blackout'''),
    ('public.open_gta_sunset_booster(date)'::regprocedure,'''sunset''')
  ) as jobs(fn,kind) loop
    select pg_get_functiondef(oid) into strict f from pg_proc where oid=item.fn and prosecdef;
    -- Some event functions recheck the ban after acquiring a lock.
    if strpos(f,anchor)=0 then raise exception 'UNKNOWN_PACK_GUARD %',item.fn;end if;
    execute overlay(f placing chr(10)||'  perform public.require_pack_verification('||item.kind||');'
      from strpos(f,anchor)+length(anchor) for 0);
  end loop;
end $draws$;
notify pgrst,'reload schema';
commit;

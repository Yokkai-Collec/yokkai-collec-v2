begin;

-- Keep existing RPC signatures, access checks and grants. Stop on schema drift.
do $migration$
declare patch record; src text;
begin
  for patch in select * from (values
    ('public.track_pro_loyalty()', $old$if tg_table_name='pro_access_grants' then$old$,
    $new$-- Auth owns auth.users but has no privileges on the private loyalty table.
  -- Its parent deletion already cascades to the periods, even if none exist.
  if tg_op='DELETE' and current_user='supabase_auth_admin' then
    if not exists(select from auth.users where id=old.user_id) then return old; end if;
  end if;
  if tg_table_name='pro_access_grants' then$new$,1),
    ('public.prepare_account_deletion(uuid)', 'return public.prepare_account_deletion_without_billing(p_user_id);',
    $new$declare manifest jsonb;
  begin
    manifest := public.prepare_account_deletion_without_billing(p_user_id);
    -- GoTrue cannot decode PostgreSQL infinity. Keep access blocked and the
    -- original evidence intact after a verified self-request has been prepared.
    if exists(select from public.anticheat_deleted_accounts
              where user_id=p_user_id and deletion_origin='self')
       and exists(select from auth.users u where u.id=p_user_id and to_jsonb(u)->>'banned_until'='infinity') then
      update auth.users set banned_until='9999-12-31 00:00:00+00'
      where id=p_user_id and banned_until='infinity';
    end if;
    return manifest;
  end;$new$,1),
    -- Preserve the empty auction page for a deleted viewer or seller before
    -- get_profile can reject a deleted seller.
    ('public.get_profile_active_auctions(uuid,jsonb,integer)',
     $old$base := public.get_profile(p_owner_id::text);
  if not (base->>'canViewCollection')::boolean
    or exists(select 1 from public.account_deletion_log where user_id in(viewer,p_owner_id))$old$,
     $new$if exists(select 1 from public.account_deletion_log where user_id in(viewer,p_owner_id)) then
    return jsonb_build_object('items','[]'::jsonb,'nextCursor',null);
  end if;
  base := public.get_profile(p_owner_id::text);
  if not (base->>'canViewCollection')::boolean$new$,1),
    ('public.billing_base_get_profile(text)', 'if not found then raise exception ''PROFILE_NOT_FOUND''',
     'if not found or exists(select from public.account_deletion_log where user_id=target.user_id) then raise exception ''PROFILE_NOT_FOUND''',1),
    ('public.get_public_profile(uuid)','where p.user_id=p_user_id;',
     'where p.user_id=p_user_id and not exists(select from public.account_deletion_log d where d.user_id=p.user_id);',1),
    ('public.search_users(text)','where user_id<>player_id and pseudo ilike',
     'where not exists(select from public.account_deletion_log d where d.user_id=user_profiles.user_id) and user_id<>player_id and pseudo ilike',1),
    ('public.get_friendships_page(jsonb,integer)', 'join public.user_profiles p on p.user_id=',
     'join public.user_profiles p on not exists(select from public.account_deletion_log d where d.user_id=p.user_id) and p.user_id=',1),
    ('public.get_friendships()', 'join public.user_profiles p on p.user_id=',
     'join public.user_profiles p on not exists(select from public.account_deletion_log d where d.user_id=p.user_id) and p.user_id=',3),
    ('public.billing_base_get_profile(text)', 'join public.user_profiles p on p.user_id=',
     'join public.user_profiles p on not exists(select from public.account_deletion_log d where d.user_id=p.user_id) and p.user_id=',1)
  ) as patches(signature,needle,replacement,n)
  loop
    src:=pg_get_functiondef(patch.signature::regprocedure);
    if (length(src)-length(replace(src,patch.needle,'')))<>length(patch.needle)*patch.n then
      raise exception 'Unexpected definition for %',patch.signature;
    end if;
    execute replace(src,patch.needle,patch.replacement);
  end loop;
end;
$migration$;

-- Page live accounts and tombstones together. Never fall back to Auth email
-- for a fenced account. Expired identities cannot be displayed or searched.
create or replace function public.admin_list_players(p_query text default '', p_limit integer default 50, p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  q text := left(btrim(coalesce(p_query,'')),100);
  result jsonb;
begin
  if not public.is_current_user_admin() then raise exception 'ADMIN_REQUIRED' using errcode='P0001'; end if;
  with accounts as (
    select u.id, p.pseudo, u.email, u.created_at, null::timestamptz deleted_at,
      p.last_seen_at, p.karas_balance, u.banned_until>now() banned
    from auth.users u left join public.user_profiles p on p.user_id=u.id
    where not exists(select from public.account_deletion_log l where l.user_id=u.id)
    union all
    select l.user_id, a.pseudo, a.email, null, l.deleted_at, null, null, false
    from public.account_deletion_log l
    left join public.anticheat_deleted_accounts a on a.user_id=l.user_id and a.identity_expires_at>now()
  ), matches as materialized (
    select * from accounts where q='' or id::text=lower(q)
      or pseudo ilike '%'||q||'%' or email ilike '%'||q||'%'
  ), page as (
    select * from matches order by coalesce(deleted_at,created_at) desc,id
    limit least(greatest(coalesce(p_limit,50),1),100) offset greatest(coalesce(p_offset,0),0)
  )
  select jsonb_build_object('total',(select count(*) from matches),
    'players',coalesce(jsonb_agg(jsonb_build_object(
      'userId',p.id,'deletedAt',p.deleted_at,
      'pseudo',case when p.deleted_at is null then coalesce(p.pseudo,split_part(p.email,'@',1),'Player') else p.pseudo end,
      'email',coalesce(p.email,''),'createdAt',p.created_at,'lastSeenAt',p.last_seen_at,
      'cardsCount',case when p.deleted_at is null then (select count(*) from public.user_cards c where c.user_id=p.id) end,
      'karasBalance',coalesce(p.karas_balance,0),'isBanned',coalesce(p.banned,false),
      'isAdmin',p.deleted_at is null and exists(select from public.admin_users a where a.user_id=p.id)
    ) order by coalesce(p.deleted_at,p.created_at) desc,p.id),'[]'::jsonb))
  into result from page p;
  return result;
end;
$$;

-- Old bookmarks and links from reports resolve to the same read-only record.
do $detail$
declare
  src text:=pg_get_functiondef('public.admin_get_player(uuid)'::regprocedure);
  needle text:='select jsonb_build_object(';
begin
  if position(needle in src)=0 or position('ADMIN_REQUIRED' in src)=0 or position('ADMIN_REQUIRED' in src)>position(needle in src) then
    raise exception 'Unexpected admin detail guard';
  end if;
  execute regexp_replace(src,'select jsonb_build_object\(', $new$
    select jsonb_build_object('userId',l.user_id,'deletedAt',l.deleted_at,
      'pseudo',a.pseudo,'email',a.email) into result
    from public.account_deletion_log l
    left join public.anticheat_deleted_accounts a on a.user_id=l.user_id and a.identity_expires_at>now()
    where l.user_id=p_user_id;
    if found then return result; end if;
    select jsonb_build_object($new$);
end;
$detail$;

commit;

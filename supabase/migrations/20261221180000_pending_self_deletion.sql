begin;

-- Only the operator can check a single, previously fenced self-request.
create function public.pending_self_deletion(p_user_id uuid)
returns timestamptz
language sql stable security definer set search_path = ''
as $$
  select l.deleted_at
  from public.account_deletion_log l
  join public.anticheat_deleted_accounts a on a.user_id = l.user_id
  join auth.users u on u.id = l.user_id
  where l.user_id = p_user_id
    and a.deletion_origin = 'self'
    and l.deleted_at <= statement_timestamp() - interval '15 minutes'
$$;

revoke all on function public.pending_self_deletion(uuid) from public, anon, authenticated;
grant execute on function public.pending_self_deletion(uuid) to service_role;

commit;

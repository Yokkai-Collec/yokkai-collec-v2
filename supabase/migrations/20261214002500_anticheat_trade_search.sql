begin;
set local lock_timeout='5s';

-- Filter before pagination, including both directions. Keep the existing event
-- ledger and its snapshots as the only source for this moderation view.
create function public.admin_find_anticheat_trades(
  p_player text, p_partner text default '', p_limit integer default 20, p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  input text;
  ids uuid[]:='{}';
  ids_match uuid[];
  player uuid;
  partner uuid;
  payload jsonb;
begin
  perform public.assert_player_not_banned();
  if not public.is_current_user_admin() then raise exception 'ADMIN_REQUIRED' using errcode='P0001'; end if;
  foreach input in array array[btrim(coalesce(p_player,'')),btrim(coalesce(p_partner,''))] loop
    if input='' then continue; end if;
    if input ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      ids:=array_append(ids,input::uuid);
    else
      select array_agg(user_id) into ids_match from public.user_profiles where lower(pseudo)=lower(input);
      if coalesce(cardinality(ids_match),0)<>1 then
        return jsonb_build_object('events','[]'::jsonb,'total',0,'unknown',true);
      end if;
      ids:=array_append(ids,ids_match[1]);
    end if;
  end loop;
  player:=ids[1];
  partner:=ids[2];
  if player is null or player=partner then
    return jsonb_build_object('events','[]'::jsonb,'total',0,'unknown',true);
  end if;
  with matches as materialized (
    select id,occurred_at from public.anticheat_events
    where event_type='trade_accepted' and (
      (actor_user_id=player and (partner is null or counterparty_user_id=partner)) or
      (counterparty_user_id=player and (partner is null or actor_user_id=partner))
    )
  ), page as (
    select id from matches order by occurred_at desc,id desc
    limit least(40,greatest(1,coalesce(p_limit,20))) offset greatest(0,p_offset)
  )
  select jsonb_build_object(
    'total',(select count(*) from matches),
    'player',public.anticheat_account_display(player)->>'pseudo',
    'partner',case when partner is not null then public.anticheat_account_display(partner)->>'pseudo' end,
    'events',coalesce(jsonb_agg(jsonb_build_object(
      'id',e.id,'occurredAt',e.occurred_at,'type',e.event_type,'subjectId',e.subject_id,
      'amount',e.amount,'cardCount',e.card_count,
      'detail',public.anticheat_event_asset_detail(e.id),
      'sanctionApplied',public.anticheat_transfer_sanctioned('trade',e.subject_id),
      'actor',jsonb_build_object('id',e.actor_user_id,'accountState',public.anticheat_account_display(e.actor_user_id)),
      'counterparty',jsonb_build_object('id',e.counterparty_user_id,'accountState',public.anticheat_account_display(e.counterparty_user_id)),
      'subjects',(select jsonb_agg(jsonb_build_object('userId',s.user_id,'riskPoints',s.risk_points,'reasonCodes',s.reason_codes))
        from public.anticheat_event_subjects s where s.event_id=e.id)
    ) order by e.occurred_at desc,e.id desc),'[]'::jsonb)
  ) into payload from page join public.anticheat_events e using(id);
  return payload;
end;
$$;
revoke all on function public.admin_find_anticheat_trades(text,text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_find_anticheat_trades(text,text,integer,integer) to authenticated;

-- Keep this page independent of the full operational workload report.
create function public.admin_anticheat_inbox()
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  perform public.assert_player_not_banned();
  if not public.is_current_user_admin() then raise exception 'ADMIN_REQUIRED' using errcode='P0001'; end if;
  return jsonb_build_object(
    'awaitingReview',(select count(*) from public.anticheat_quarantines where status='AWAITING_REVIEW'),
    'pendingAppeals',(select count(*) from public.anticheat_sanction_appeals a
      where not exists(select 1 from public.anticheat_sanction_appeal_decisions d where d.appeal_id=a.id))
  );
end;
$$;
revoke all on function public.admin_anticheat_inbox() from public,anon,authenticated,service_role;
grant execute on function public.admin_anticheat_inbox() to authenticated;
notify pgrst,'reload schema';
commit;

begin;

-- Keep any unspent Regular Packs from an earlier day 11 claim.
alter table public.christmas_advent_claims
  drop constraint christmas_advent_claims_granted_kind_check,
  add constraint christmas_advent_claims_granted_kind_check
    check (granted_kind in ('regular', 'decision', 'cosmetic', 'advent', 'karas')),
  add column karas_claimed boolean not null default false;

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    (
      'public.christmas_advent_rewards()',
      $before$(11, 'regular',  3, null),$before$,
      $after$(11, 'karas', 1000, null),$after$
    ),
    (
      'public.claim_christmas_advent_gift(uuid,integer,uuid)',
      $before$  insert into public.christmas_advent_claims as claims(user_id, day, granted_kind, packs_remaining)$before$,
      $after$  if reward.kind = 'karas' then
    insert into public.christmas_advent_claims as claims(user_id, day, granted_kind, karas_claimed)
      values (p_player, p_day, 'karas', true)
      on conflict (user_id, day) do update set karas_claimed = true where not claims.karas_claimed;
    if found then perform public.credit_karas(p_player, reward.quantity); end if;
    return;
  end if;

  insert into public.christmas_advent_claims as claims(user_id, day, granted_kind, packs_remaining)$after$
    ),
    (
      'public.get_christmas_event()',
      $before$cross join lateral (select c.granted_kind is not null or (r.day = 15 and c.day is not null) as opened) claim$before$,
      $after$cross join lateral (select case
        when r.kind = 'karas' then coalesce(c.karas_claimed, false)
        else c.granted_kind is not null or (r.day = 15 and c.day is not null)
      end as opened) claim$after$
    )
  ) as patches(signature, old_sql, new_sql)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition, patch.old_sql) = 0 then
      raise exception 'Christmas day 11 patch missing in %', patch.signature;
    end if;
    execute replace(definition, patch.old_sql, patch.new_sql);
  end loop;
end $patch$;

notify pgrst, 'reload schema';
commit;

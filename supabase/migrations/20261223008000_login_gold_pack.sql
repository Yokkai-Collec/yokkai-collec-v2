begin;
set local lock_timeout = '3s';

-- One non-repeatable credit, independent of Advent dates and claims.
-- Existing year-one players get the replacement without replaying the other gifts.
alter table public.daily_login_rewards
  add column gold_available boolean not null default false;
update public.daily_login_rewards set gold_available=true where total>=365;

update public.login_day_gifts
set items=array_prepend('gold_pack',array_remove(array_remove(items,'solstice'),'gold_pack'))
where day=365;

update public.daily_login_rewards r
set last_gift=r.last_gift || jsonb_build_object('items',g.items)
from public.login_day_gifts g
where r.total=365 and g.day=365 and r.last_gift->>'day'='365';

-- Keep the old serials archived, but stop allocating them.
-- Count both reserves in the year-round pack endpoint. Do not mix them
-- with the Regular Pack counter or alter the Christmas event response.
alter table public.regular_pack_openings
  drop constraint regular_pack_openings_source_check,
  add constraint regular_pack_openings_source_check check (source in (
    'referral_reward','legacy_bonus','timed','maintenance_compensation',
    'christmas_advent','christmas_tree','login_gold'
  ));

do $patch$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('public.login_exclusives()',
     $old$(365,'solstice',null)$old$,
     $new$(365,'gold_pack',null)$new$),
    ('public.daily_login_bonus(text,date,text)',
     $old$solstice=case when state.total=365 and solstice is null then nextval('public.legacy_solstice_serial') else solstice end$old$,
     $new$gold_available=state.total=365 or state.gold_available$new$),
    ('public.daily_login_bonus(text,date,text)',
     $old$'serials',jsonb_build_object('solstice',state.solstice,'immortal',state.immortal)$old$,
     $new$'goldAvailable',state.gold_available,'serials',jsonb_build_object('immortal',state.immortal)$new$),
    ('public.get_regular_pack_status()',
     $old$'available',reserve_available+bonus,$old$,
     $new$'available',reserve_available+bonus,
    'goldPacks',coalesce((select r.gold_available::integer from public.daily_login_rewards r
                           where r.user_id=player),0)
      + coalesce((select c.packs_remaining from public.christmas_advent_claims c
                  where c.user_id=player and c.day=15 and c.granted_kind='regular_lr'),0),$new$),
    -- The same opening transaction holds the player row lock, debits one
    -- credit, draws the five cards and skips ordinary LR pity progression.
    ('public.open_regular_pack_for_kind(boolean,integer)',
     $old$if not public.take_christmas_pack_credit(player_id, 'regular_lr') then
      raise exception 'PACK_NOT_READY';
    end if;
    source_name := 'christmas_advent';
    guaranteed_lr := true;$old$,
     $new$update public.daily_login_rewards set gold_available=false
    where user_id=player_id and gold_available;
    if found then
      source_name := 'login_gold';
    elsif public.take_christmas_pack_credit(player_id, 'regular_lr') then
      source_name := 'christmas_advent';
    else
      raise exception 'PACK_NOT_READY';
    end if;
    guaranteed_lr := true;$new$)
  ) as patches(signature,before_sql,after_sql)
  loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if strpos(definition,patch.before_sql)=0 then
      raise exception 'Missing Gold Pack integration point in %',patch.signature;
    end if;
    execute replace(definition,patch.before_sql,patch.after_sql);
  end loop;
end
$patch$;

notify pgrst,'reload schema';
commit;

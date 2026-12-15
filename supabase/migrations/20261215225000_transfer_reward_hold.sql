begin;
set local lock_timeout='3s';

-- Packs and grants insert new instances. Trades, auction settlements and
-- direct purchases all transfer the existing instance to another player.
alter table public.user_cards add column karas_eligible_at timestamptz;
create function public.start_transfer_reward_hold() returns trigger
language plpgsql set search_path='' as $$
begin
  new.karas_eligible_at:=clock_timestamp()+interval '48 hours';
  return new;
end;
$$;
revoke all on function public.start_transfer_reward_hold() from public,anon,authenticated,service_role;
create trigger start_transfer_reward_hold before update of user_id on public.user_cards
  for each row when (new.user_id is distinct from old.user_id)
  execute function public.start_transfer_reward_hold();

-- Count elapsed time for recent transfers before the launch payout. A false
-- first-owner flag alone is insufficient (notably for local evolutions).
with recent as materialized (
  select to_user player,unnest(offered_card_ids) instance from public.trade_offers
    where status='accepted' and updated_at>=now()-interval '49 hours'
  union all
  select from_user,unnest(requested_card_ids) from public.trade_offers
    where status='accepted' and updated_at>=now()-interval '49 hours'
  union all
  select buyer_id,card_instance_id from public.auctions
    where status='sold' and ends_at>=now()-interval '49 hours'
)
update public.user_cards u set karas_eligible_at=u.date_obtention+interval '48 hours'
from recent r where u.id=r.instance and u.user_id=r.player
  and u.date_obtention>now()-interval '48 hours' and not u.is_first_owner;

-- Read the locked inputs before they are consumed. The result inherits the
-- last outstanding deadline, never a new 48-hour period for evolving.
do $evolution$
declare
  fn regprocedure;
  src text;
  deletion text:='delete from public.user_cards where user_id=player_id and id=any(p_card_instance_ids);';
begin
  foreach fn in array array['public.evolve_lr_card(uuid[])'::regprocedure,'public.evolve_ssr_card(uuid[])'::regprocedure] loop
    src:=pg_get_functiondef(fn);
    if strpos(src,'player_id uuid := auth.uid();')=0 or strpos(src,deletion)=0
      or strpos(src,'is_first_owner,custom_image_url)')=0 or strpos(src,'inherited_image) returning id')=0
      then raise exception 'EVOLUTION_HOLD_DRIFT %',fn; end if;
    src:=replace(src,'player_id uuid := auth.uid();','player_id uuid := auth.uid(); hold_until timestamptz;');
    src:=replace(src,deletion,'select max(karas_eligible_at) into hold_until from public.user_cards
      where user_id=player_id and id=any(p_card_instance_ids); '||deletion);
    src:=replace(src,'is_first_owner,custom_image_url)','is_first_owner,custom_image_url,karas_eligible_at)');
    execute replace(src,'inherited_image) returning id','inherited_image,hold_until) returning id');
  end loop;
end;
$evolution$;
commit;

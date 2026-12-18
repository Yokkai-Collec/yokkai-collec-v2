begin;
set local lock_timeout='3s';

-- Counters survive account deletion. Each upsert holds one row until commit.
create table public.master_reward_counters (
  scope text primary key, last_number bigint not null check(last_number>0)
);
alter table public.master_reward_counters enable row level security;
revoke all on public.master_reward_counters from public,anon,authenticated,service_role;

alter table public.binder_prestige
  add column world_rank bigint,
  add column mastered_at timestamptz,
  add column master_card uuid;

with ranked as (
  select user_id,binder_key,row_number() over(partition by binder_key order by updated_at,user_id) as n
  from public.binder_prestige where stage=3
)
update public.binder_prestige p set world_rank=r.n, mastered_at=p.updated_at
from ranked r where p.user_id=r.user_id and p.binder_key=r.binder_key;
insert into public.master_reward_counters
select binder_key,max(world_rank) from public.binder_prestige where stage=3 group by binder_key;
create unique index binder_master_rank on public.binder_prestige(binder_key,world_rank) where stage=3;
alter table public.binder_prestige add constraint master_rewards_valid check (
  (stage=3 and world_rank is not null and world_rank>0 and mastered_at is not null
    or stage<3 and world_rank is null and mastered_at is null)
  and (master_card is null or stage=3)
);

create function public.assign_master_rank() returns trigger language plpgsql set search_path='' as $$
begin
  if new.stage=3 and (tg_op='INSERT' or old.stage<3) then
    insert into public.master_reward_counters as c values(new.binder_key,1)
      on conflict(scope) do update set last_number=c.last_number+1
      returning last_number into new.world_rank;
    new.mastered_at:=clock_timestamp();
  end if;
  return new;
end $$;
revoke all on function public.assign_master_rank() from public,anon,authenticated,service_role;
create trigger assign_master_rank before insert or update of stage on public.binder_prestige
  for each row execute function public.assign_master_rank();

-- Keep the existing completion calculation and the binder page's visibility checks.
alter function public.binder_prestige_state(uuid,text) rename to binder_prestige_progress;
create function public.binder_prestige_state(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  select public.binder_prestige_progress(p_player,p_key) || coalesce((
    select jsonb_build_object(
      'worldRank',b.world_rank,'masteredAt',b.mastered_at,
      'masters',(select count(*) from public.binder_prestige where stage=3 and binder_key=p_key),
      'players',(select count(*) from public.user_profiles),
      'masterCard',case when b.master_card is not null then jsonb_build_object(
        'cardId',b.master_card,'frame','solstice',
        'name',c.nom,'image',c.image_url,'rarity',c.rarete_base,
        'owned',exists(select 1 from public.user_cards u where u.user_id=p_player and u.card_id=b.master_card)
      ) end)
    from public.binder_prestige b
    left join public.cards c on c.id=b.master_card
    where b.user_id=p_player and b.binder_key=p_key and b.stage=3
  ),'{}'::jsonb)
$$;
revoke all on function public.binder_prestige_state(uuid,text) from public,anon,authenticated,service_role;

create function public.set_master_card(p_binder_key text,p_card_id uuid)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare player uuid:=auth.uid(); chosen text:=public.canonical_binder_key(p_binder_key);
begin
  if player is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  perform 1 from public.binder_prestige where user_id=player and binder_key=chosen
    and stage=3 and master_card is null for update;
  if not found then raise exception 'MASTER_CARD_UNAVAILABLE'; end if;
  perform 1 from public.user_cards u where u.user_id=player and u.card_id=p_card_id
    and exists(select 1 from public.catalogue_binder_links l where l.binder_key=chosen and l.card_id=u.card_id)
    limit 1 for update;
  if not found then raise exception 'INVALID_MASTER_CARD'; end if;
  update public.binder_prestige set master_card=p_card_id
    where user_id=player and binder_key=chosen;
  return public.binder_prestige_state(player,chosen);
end $$;
revoke all on function public.set_master_card(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.set_master_card(text,uuid) to authenticated;
-- Keep the original prestige tokens for older clients. Add frame metadata only for visible cards.
create or replace function public.get_visible_card_prestige(p_instances uuid[],p_catalogue uuid[])
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare viewer uuid:=auth.uid();
begin
  if viewer is null then raise exception 'AUTH_REQUIRED'; end if;
  perform public.assert_player_not_banned();
  if p_instances is null or p_catalogue is null or cardinality(p_instances)+cardinality(p_catalogue)>500
    then raise exception 'INVALID_PRESTIGE_BATCH'; end if;

  return (
    with copies as materialized (
      select u.id,u.user_id,u.card_id from public.user_cards u where u.id=any(p_instances)
    ), owners as materialized (
      select user_id from (select distinct user_id from copies) people
      where user_id=viewer or public.can_view_collection(viewer,user_id)
    ), requested as materialized (
      select 'i:'||c.id as token,c.user_id,c.card_id from copies c join owners using(user_id)
      union all select 'c:'||id,viewer,id from unnest(p_catalogue) id
    )
    select coalesce(jsonb_agg(r.token),'[]'::jsonb) ||
      coalesce(jsonb_agg(jsonb_build_object('token',r.token,'frame','solstice'))
        filter (where exists(select 1 from public.binder_prestige b
          where b.user_id=r.user_id and b.master_card=r.card_id and b.stage=3)),'[]'::jsonb)
    from requested r
    where exists(select 1 from public.binder_prestige b where b.user_id=r.user_id)
      and public.card_has_prestige(r.user_id,r.card_id)
  );
end $$;
notify pgrst,'reload schema';
commit;

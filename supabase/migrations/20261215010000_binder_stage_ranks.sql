begin;
set local lock_timeout='3s';

alter table public.binder_prestige
  add column prestige_rank bigint,
  add column prestige_at timestamptz,
  add column elite_rank bigint,
  add column elite_at timestamptz;

-- Only the most recent transition was timestamped before this migration.
-- Leave older, unobservable transitions unranked.
with ranked as (
  select user_id,binder_key,row_number() over(partition by binder_key,stage order by updated_at,user_id) as n
  from public.binder_prestige where stage in (1,2)
)
update public.binder_prestige b set
  prestige_rank=case when stage=1 then r.n end,
  prestige_at=case when stage=1 then updated_at end,
  elite_rank=case when stage=2 then r.n end,
  elite_at=case when stage=2 then updated_at end
from ranked r where b.user_id=r.user_id and b.binder_key=r.binder_key;

create unique index binder_prestige_rank on public.binder_prestige(binder_key,prestige_rank) include (elite_rank,world_rank);
create unique index binder_elite_rank on public.binder_prestige(binder_key,elite_rank) where elite_rank is not null;

-- Prefix lower stages so existing Master counters and ranks never change.
insert into public.master_reward_counters(scope,last_number)
select 'stage:'||stage||':'||binder_key,count(*) from public.binder_prestige
where stage in (1,2) group by binder_key,stage;

create function public.assign_binder_stage_rank() returns trigger language plpgsql set search_path='' as $$
declare place bigint;
begin
  if new.stage in (1,2) and (tg_op='INSERT' or old.stage<new.stage) then
    insert into public.master_reward_counters as c values('stage:'||new.stage||':'||new.binder_key,1)
      on conflict(scope) do update set last_number=c.last_number+1
      returning last_number into place;
    if new.stage=1 then
      new.prestige_rank:=place;
      new.prestige_at:=clock_timestamp();
    else
      new.elite_rank:=place;
      new.elite_at:=clock_timestamp();
    end if;
  end if;
  return new;
end $$;
revoke all on function public.assign_binder_stage_rank() from public,anon,authenticated,service_role;
create trigger assign_binder_stage_rank before insert or update of stage on public.binder_prestige
  for each row execute function public.assign_binder_stage_rank();

-- Keep the Master fields for profiles and existing clients.
create or replace function public.binder_prestige_state(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  select public.binder_prestige_progress(p_player,p_key) || coalesce((
    select jsonb_build_object(
      -- The first pick can be outside the current page or search.
      'firstCard',(select jsonb_build_object(
        'id',fc.id,'name',fc.nom,'category',fc.categorie,'rarity',fc.rarete_base,
        'image',coalesce(
          (array_agg(u.custom_image_url order by u.date_obtention desc,u.id desc)
            filter(where nullif(btrim(u.custom_image_url),'') is not null))[1],fc.image_url),
        'owned',count(u.id)>0,'shiny',coalesce(bool_or(u.is_shiny),false),
        'isEvolved',coalesce(bool_or(u.is_evolved),false)
      ) from public.cards fc left join public.user_cards u on u.card_id=fc.id and u.user_id=p_player
        where fc.id=b.first_card group by fc.id),
      'players',(select count(*) from public.user_profiles),
      'records',jsonb_strip_nulls(jsonb_build_object(
        '1',case when b.prestige_rank is not null then jsonb_build_object(
          'rank',b.prestige_rank,'at',b.prestige_at,'reached',stats.first_count) end,
        '2',case when b.elite_rank is not null then jsonb_build_object(
          'rank',b.elite_rank,'at',b.elite_at,'reached',stats.elite_count) end
      ))
    ) || case when b.stage=3 then jsonb_build_object(
      'worldRank',b.world_rank,'masteredAt',b.mastered_at,'masters',stats.master_count,
      'masterCard',case when b.master_card is not null then jsonb_build_object(
        'cardId',b.master_card,'frame','solstice',
        'name',c.nom,'image',c.image_url,'rarity',c.rarete_base,'category',c.categorie,
        'isEvolved',exists(select 1 from public.user_cards u where u.user_id=p_player and u.card_id=b.master_card and u.is_evolved),
        'shiny',exists(select 1 from public.user_cards u where u.user_id=p_player and u.card_id=b.master_card and u.is_shiny),
        'owned',exists(select 1 from public.user_cards u where u.user_id=p_player and u.card_id=b.master_card)
      ) end) else '{}'::jsonb end
    from public.binder_prestige b
    left join public.cards c on c.id=b.master_card
    cross join lateral (
      select count(*) first_count,count(elite_rank) elite_count,count(world_rank) master_count
      from public.binder_prestige where binder_key=b.binder_key
    ) stats
    where b.user_id=p_player and b.binder_key=p_key
  ),'{}'::jsonb)
$$;
revoke all on function public.binder_prestige_state(uuid,text) from public,anon,authenticated,service_role;
commit;

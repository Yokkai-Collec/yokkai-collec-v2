begin;
set local lock_timeout='3s';

-- V2. Round the original curve before compressing the part above 10k.
-- For tiny collections, suppress thresholds crossed by the same first card.
create function public.category_karas(n integer, target integer) returns integer
language sql immutable strict set search_path='' as $$
  with curve as (
    select case when n<=20 then 100*n else 500*round(0.8*sqrt(n::numeric))::int end raw
  ), budget as (
    select least(30000,case when raw<=10000 then raw
      else 10000+500*round((raw-10000)/1000.0)::int end) total from curve
  )
  select case when n<=0 then 0 when n<4 then case when target=100 then total else 0 end
    else total * case target when 25 then 5 when 50 then 15 when 75 then 30 when 100 then 50 else 0 end / 100 end
  from budget
$$;
revoke all on function public.category_karas(integer,integer) from public,anon,authenticated,service_role;

-- Keep the existing IDs and claims, including the historical MANWHA spelling.
-- Disabled rows are retained for references, never displayed or payable.
alter table public.achievement_catalogue add column category_enabled boolean not null default true,
  add column category_size integer;

create function public.refresh_category_rewards() returns void
language plpgsql set search_path='' as $$
begin
  with sizes as materialized (
    select categorie, count(*)::int n from public.cards where categorie is not null group by categorie
  ), tiers as materialized (
    select 'completionist-'||md5(case when categorie='MANHWA' then 'MANWHA' else categorie end)||'-'||target id,
      categorie, n, target, public.category_karas(n,target) reward
    from sizes cross join unnest(array[25,50,75,100]) target
  ), retired as (
    update public.achievement_catalogue a set category_enabled=false
    where a.condition_type='catalog_cards_collected_category_percent' and a.category_enabled
      and not exists(select 1 from tiers t where t.id=a.id and t.reward>0)
  )
  insert into public.achievement_catalogue as a
    (id,titre,description,condition_type,condition_value,condition_categorie,karas_reward,family_key,section,category_size)
  select id,'Completionist','Complete a category.','catalog_cards_collected_category_percent',
    target,categorie,reward,'completionist','collection',n from tiers where reward>0 order by id
  on conflict(id) do update set karas_reward=excluded.karas_reward,category_enabled=true,
    condition_categorie=excluded.condition_categorie, category_size=excluded.category_size
  where a.category_size is distinct from excluded.category_size or not a.category_enabled or a.karas_reward<>excluded.karas_reward or a.condition_categorie<>excluded.condition_categorie;

  insert into public.player_title_catalog(id,completion_key,completion_name,completion_categories)
    select 'full_category_'||md5(condition_categorie),'category:'||md5(condition_categorie),
      condition_categorie,array[condition_categorie]
    from public.achievement_catalogue
    where condition_type='catalog_cards_collected_category_percent' and condition_value=100 and category_enabled
  on conflict(id) do nothing;
end;
$$;
revoke all on function public.refresh_category_rewards() from public,anon,authenticated,service_role;
create function public.on_category_catalogue_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('category-rewards',0));
  perform public.refresh_category_rewards();
  return null;
end;
$$;
revoke all on function public.on_category_catalogue_change() from public,anon,authenticated,service_role;
create trigger category_rewards_refresh after insert or delete or update of categorie on public.cards
  for each statement execute function public.on_category_catalogue_change();
select public.refresh_category_rewards();

create or replace function public.get_binder_completion_titles() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(t.id,jsonb_build_object(
    'name',t.completion_name,'categories',t.completion_categories,
    'active',case when t.completion_key like 'category:%' then exists(
      select 1 from public.achievement_catalogue a where a.condition_categorie=t.completion_name
      and a.condition_type='catalog_cards_collected_category_percent' and a.category_enabled)
      else coalesce(b.total,0)>0 end
  )), '{}'::jsonb)
  from public.player_title_catalog t left join public.catalogue_binder_totals b
    on b.binder_key=t.completion_key
  where t.completion_key is not null
$$;
revoke all on function public.get_binder_completion_titles() from public,anon,authenticated,service_role;
grant execute on function public.get_binder_completion_titles() to authenticated;

create function public.unlock_category_title() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  insert into public.player_title_unlocks(user_id,title_id)
    select new.user_id,'full_category_'||md5(a.condition_categorie)
    from public.achievement_catalogue a
    where a.id=new.achievement_id and a.condition_type='catalog_cards_collected_category_percent'
      and a.condition_value=100 and a.category_enabled
    on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.unlock_category_title() from public,anon,authenticated,service_role;
create trigger category_title_on_completion after insert or update of completed_at on public.user_catalogue_achievements
  for each row when (new.completed_at is not null) execute function public.unlock_category_title();
insert into public.player_title_unlocks(user_id,title_id,seen_at)
 select u.user_id,'full_category_'||md5(a.condition_categorie),now()
 from public.user_catalogue_achievements u join public.achievement_catalogue a on a.id=u.achievement_id
 join public.user_profiles p on p.user_id=u.user_id
 where u.completed_at is not null and a.condition_type='catalog_cards_collected_category_percent'
   and a.condition_value=100 and a.category_enabled
   -- The former one-card MEME milestone still owns its claim, but it does
   -- not establish completion of today's category for the new title.
   and (a.condition_categorie<>'MEME' or not exists (
     select 1 from public.cards c where c.categorie='MEME' and not exists (
       select 1 from public.user_cards uc where uc.user_id=u.user_id and uc.card_id=c.id)))
 on conflict do nothing;

-- The old Manga categories had their own achievement IDs. Reuse receipts
-- by player and percentage, never the old progress or completion itself.
create function public.manga_alias_claim(player uuid, target integer) returns timestamptz
language sql stable set search_path='' as $$
  select min(paid_at) from (
    select u.claimed_at paid_at
    from public.user_catalogue_achievements u
    join public.achievement_catalogue a on a.id=u.achievement_id
    where u.user_id=player and a.condition_type='catalog_cards_collected_category_percent'
      and a.condition_categorie in ('MANGA','MANGA / ANIME','MANGA/ANIME')
      and a.condition_value=target and u.claimed_at is not null
    union all
    select least(c.claimed_at,l.claimed_at)
    from public.user_legacy_specialist_categories s
    left join public.user_catalogue_achievements c on c.user_id=s.user_id and c.achievement_id='specialiste'
    left join public.user_achievements l on l.user_id=s.user_id and l.achievement_id='specialiste'
    where target=50 and s.user_id=player and s.category in ('MANGA','MANGA / ANIME','MANGA/ANIME')
  ) claims
$$;
revoke all on function public.manga_alias_claim(uuid,integer) from public,anon,authenticated,service_role;

-- A canonical tier may already be open, or become earned after launch.
-- In both cases the normal claim guard sees the original payment date.
create function public.inherit_manga_claim() returns trigger
language plpgsql set search_path='' as $$
begin
  select public.manga_alias_claim(new.user_id,a.condition_value::int) into new.claimed_at
  from public.achievement_catalogue a where a.id=new.achievement_id;
  return new;
end;
$$;
revoke all on function public.inherit_manga_claim() from public,anon,authenticated,service_role;
create trigger inherit_manga_claim before insert or update of completed_at on public.user_catalogue_achievements
  for each row when (new.completed_at is not null and new.claimed_at is null
    and new.achievement_id like 'completionist-'||md5('ANIME/MANGA')||'-%')
  execute function public.inherit_manga_claim();

with receipts as materialized (
  select u.user_id,u.achievement_id,public.manga_alias_claim(u.user_id,a.condition_value::int) paid_at
  from public.user_catalogue_achievements u join public.achievement_catalogue a on a.id=u.achievement_id
  where a.condition_type='catalog_cards_collected_category_percent' and a.condition_categorie='ANIME/MANGA'
    and u.completed_at is not null and u.claimed_at is null
)
update public.user_catalogue_achievements u set claimed_at=r.paid_at from receipts r
where r.user_id=u.user_id and r.achievement_id=u.achievement_id and r.paid_at is not null
  and u.claimed_at is null;

-- Cosmetics follow normal achievement completion. Reserve the distinct-card
-- threshold only when it was not already met with mature copies. Existing
-- completions keep their entitlement even after catalogue expansion.
alter table public.user_catalogue_achievements add column karas_required integer;
alter table public.user_legacy_specialist_categories add column karas_required integer;

-- Save valid peaks before cards leave. A pack pull or fully matured trade
-- still counts if the player trades it away before visiting Achievements.
-- Reconstruct the outgoing player's distinct cards once per batch. Ignore
-- metadata edits and outgoing copies that are themselves still on hold.
create function public.remember_mature_categories() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  with lost as materialized (
    select o.user_id,o.card_id,c.categorie
    from old_cards o join public.cards c on c.id=o.card_id
    join public.user_profiles p on p.user_id=o.user_id
    where c.categorie is not null and coalesce(o.karas_eligible_at,'-infinity')<=now()
      and not exists(select 1 from public.user_cards u where u.id=o.id and u.user_id=o.user_id)
  ), previous as (
    select * from lost
    union
    select u.user_id,u.card_id,c.categorie from (select distinct user_id,categorie from lost) l
    join public.user_cards u on u.user_id=l.user_id
    join public.cards c on c.id=u.card_id and c.categorie=l.categorie
    where coalesce(u.karas_eligible_at,'-infinity')<=now()
  )
  insert into public.user_progress_counters(user_id,metric,value)
    select user_id,'mature_category:'||categorie,count(*) from previous group by user_id,categorie
    order by user_id,categorie
  on conflict(user_id,metric) do update set value=excluded.value
    where public.user_progress_counters.value<excluded.value;
  return null;
end;
$$;
revoke all on function public.remember_mature_categories() from public,anon,authenticated,service_role;
create trigger mature_category_transfer after update on public.user_cards
  referencing old table as old_cards for each statement execute function public.remember_mature_categories();
create trigger mature_category_removal after delete on public.user_cards
  referencing old table as old_cards for each statement execute function public.remember_mature_categories();

create function public.category_reward_due(player uuid,cat text,needed integer)
returns timestamptz language sql stable strict set search_path='' as $$
  with copies as (
    select min(coalesce(u.karas_eligible_at,'-infinity')) eligible
    from public.user_cards u join public.cards c on c.id=u.card_id
    where u.user_id=player and c.categorie=cat group by u.card_id
    order by 1 offset greatest(needed-1,0) limit 1
  ), deadline as (
    select coalesce((select eligible from copies),'infinity') due
  )
  select case when due>now() and not exists (
    select 1 from public.user_progress_counters where user_id=player and metric='mature_category:'||cat and value>=needed
  ) then due end from deadline
$$;
revoke all on function public.category_reward_due(uuid,text,integer) from public,anon,authenticated,service_role;

create function public.reserve_category_reward() returns trigger
language plpgsql set search_path='' as $$
declare cat text; needed integer;
begin
  if tg_table_name='user_legacy_specialist_categories' then
    cat:=new.category;
    select ceil(category_size/2.0)::int into needed from public.achievement_catalogue
      where condition_type='catalog_cards_collected_category_percent' and condition_categorie=cat
        and condition_value=50 and category_enabled;
  else
    select condition_categorie,ceil(category_size*condition_value/100.0)::int into cat,needed
    from public.achievement_catalogue where id=new.achievement_id and category_enabled
      and condition_type='catalog_cards_collected_category_percent';
  end if;
  if public.category_reward_due(new.user_id,cat,needed) is not null then
    new.karas_required:=needed;
  end if;
  return new;
end;
$$;
revoke all on function public.reserve_category_reward() from public,anon,authenticated,service_role;
create trigger reserve_category_reward before insert or update of completed_at on public.user_catalogue_achievements
  for each row when (new.completed_at is not null and new.claimed_at is null and new.achievement_id like 'completionist-%')
  execute function public.reserve_category_reward();
create trigger reserve_specialist_reward before insert on public.user_legacy_specialist_categories
  for each row execute function public.reserve_category_reward();

-- Specialist represents exactly one of the per-category 50% tiers. Resolve it
-- on the server even for an old client that never opened the new catalogue.
create function public.specialist_amount(player uuid) returns integer
language plpgsql set search_path='' as $$
declare cat text; amount integer; snapshot jsonb;
begin
  select category into cat from public.user_legacy_specialist_categories where user_id=player;
  if cat is null then
    if not exists(select 1 from public.user_achievements where user_id=player and achievement_id='specialiste' and completed_at is not null) then return null; end if;
    snapshot:=public.achievement_snapshot(player);
    insert into public.user_legacy_specialist_categories(user_id,category)
      select player,a.condition_categorie from public.achievement_catalogue a
      join jsonb_each_text(snapshot) s on s.key='category:'||a.condition_categorie
      where a.condition_type='catalog_cards_collected_category_percent' and a.condition_value=50
        and (a.condition_categorie<>'ANIME/MANGA' or public.manga_alias_claim(player,50) is null)
        and a.category_enabled and (snapshot->>('category:'||a.condition_categorie))::numeric>=50
      order by (snapshot->>('category:'||a.condition_categorie))::numeric desc,s.key limit 1 on conflict do nothing;
    select category into cat from public.user_legacy_specialist_categories where user_id=player;
  end if;
  if cat is null then
    -- Preserve orphaned legacy entitlements when there is no remaining evidence of the original category.
    if coalesce((snapshot->>'cards_collected_category_percent')::numeric,0)<50 then
      return (select karas_reward from public.achievement_catalogue where id='specialiste');
    end if;
    return null;
  end if;
  if cat='ANIME/MANGA' and public.manga_alias_claim(player,50) is not null then return null; end if;
  select a.karas_reward into amount from public.achievement_catalogue a
    where a.condition_type='catalog_cards_collected_category_percent' and a.condition_categorie=cat
      and a.condition_value=50 and a.category_enabled;
  return amount;
end;
$$;
revoke all on function public.specialist_amount(uuid) from public,anon,authenticated,service_role;

-- Retain the deployed evaluator, including legacy locks, notification refresh
-- and all unrelated milestones. Abort on drift instead of silently missing a hook.
do $patch$
declare
  src text:=pg_get_functiondef('public.evaluate_achievement_catalogue(boolean)'::regprocedure);
  start_pos int:=strpos(src,' insert into public.achievement_catalogue(');
  end_pos int:=strpos(src,' insert into public.user_catalogue_achievements(');
  marker text;
begin
  if start_pos=0 or end_pos<=start_pos or strpos(src,'snapshot:=public.achievement_snapshot(player)')=0 then
    raise exception 'CATEGORY_EVALUATOR_DRIFT';
  end if;
  src:=left(src,start_pos-1)||$part$
 snapshot:=public.achievement_snapshot(player); pro:=public.billing_has_game_pro(player);
 -- Old MEME completions are permanent. Their completion trigger will not
 -- fire again, so reconcile the title from the distinct-card percentage.
 if (snapshot->>'category:MEME')::numeric>=100 then
   insert into public.player_title_unlocks(user_id,title_id)
   select player,'full_category_'||md5('MEME')
   where exists(select 1 from public.user_catalogue_achievements u
     where u.user_id=player and u.achievement_id='completionist-'||md5('MEME')||'-100'
       and u.completed_at is not null)
     and not exists(select 1 from public.player_title_unlocks t
       where t.user_id=player and t.title_id='full_category_'||md5('MEME'))
   on conflict do nothing;
 end if;
 insert into public.user_legacy_specialist_categories(user_id,category)
 select player,substr(e.key,10) from jsonb_each(snapshot) e
 join public.achievement_catalogue tier on tier.condition_categorie=substr(e.key,10)
   and tier.condition_type='catalog_cards_collected_category_percent' and tier.condition_value=50 and tier.category_enabled
 where e.key like 'category:%' and (e.value::text)::numeric>=50
   and not exists(select 1 from public.user_legacy_specialist_categories where user_id=player)
   and (tier.condition_categorie<>'ANIME/MANGA' or public.manga_alias_claim(player,50) is null)
 order by(e.value::text)::numeric desc,e.key limit 1 on conflict(user_id) do nothing;
$part$||substr(src,end_pos);
  src:=replace(src,'where(not a.pro_required', $part$where a.category_enabled
    and (a.id<>'specialiste' or exists(select 1 from public.user_legacy_specialist_categories where user_id=player))
    and (not a.pro_required$part$);
  src:=replace(src,$part$'karasReward',a.karas_reward$part$,
    $part$'karasReward',case when a.id='specialiste' then public.specialist_amount(player) else a.karas_reward end,
      'karasEligibleAt',case when u.completed_at is not null and u.claimed_at is null then
        case when a.id='specialiste' then public.category_reward_due(player,legacy.category,legacy.karas_required)
        else public.category_reward_due(player,a.condition_categorie,u.karas_required) end end$part$);
  src:=replace(src,$part$where (a.family_key<>'completionist'$part$,
    $part$where a.category_enabled and (a.id<>'specialiste' or public.specialist_amount(player) is not null)
    and (a.family_key<>'completionist'$part$);
  src:=replace(src,$part$in('eclat-inattendu','specialiste','transcendance')$part$,
    $part$in('eclat-inattendu','transcendance')$part$);
  if strpos(src,'where a.category_enabled and')=0 or strpos(src,'then public.specialist_amount(player)')=0
    or strpos(src,'where a.category_enabled'||chr(10))=0 then raise exception 'CATEGORY_FILTER_DRIFT'; end if;
  execute src;

  src:=pg_get_functiondef('public.claim_achievement(text)'::regprocedure);
  marker:='balance:=public.credit_karas(player_id,reward);';
  if strpos(src,marker)=0 then raise exception 'SPECIALIST_CLAIM_DRIFT'; end if;
  execute replace(src,marker,$part$
  if p_achievement_id='specialiste' then
    reward:=public.specialist_amount(player_id);
    if reward is null then raise exception 'ACHIEVEMENT_LOCKED'; end if;
    if exists(select 1 from public.user_legacy_specialist_categories l where l.user_id=player_id
      and public.category_reward_due(player_id,l.category,l.karas_required) is not null)
      then raise exception 'KARAS_PENDING'; end if;
  end if;
  $part$||marker);

  src:=pg_get_functiondef('public.claim_catalogue_achievement(text)'::regprocedure);
  marker:='select karas_reward into amount from public.achievement_catalogue where id=p_achievement_id;';
  if strpos(src,marker)=0 then raise exception 'CATEGORY_CLAIM_DRIFT'; end if;
  execute replace(src,marker,$part$
  select case when a.id='specialiste' then public.specialist_amount(player) else a.karas_reward end
  into amount from public.achievement_catalogue a where a.id=p_achievement_id and a.category_enabled
    and not (a.condition_type='catalog_cards_collected_category_percent' and a.condition_value=50
      and exists(select 1 from public.user_legacy_specialist_categories l
        where l.user_id=player and l.category=a.condition_categorie));
  if amount is null then raise exception 'ACHIEVEMENT_LOCKED'; end if;
  if earned.karas_required is not null then
    perform 1 from public.user_profiles where user_id=player for update;
    if exists(select 1 from public.achievement_catalogue a where a.id=p_achievement_id
      and public.category_reward_due(player,a.condition_categorie,earned.karas_required) is not null)
      then raise exception 'KARAS_PENDING'; end if;
  end if;
  $part$);

  src:=pg_get_functiondef('public.claim_achievement_upgrade(text)'::regprocedure);
  marker:='where id=p_achievement_id and karas_reward>';
  if strpos(src,marker)=0 then raise exception 'CATEGORY_UPGRADE_DRIFT'; end if;
  execute replace(src,marker,$part$where id=p_achievement_id and id<>'specialiste' and karas_reward>$part$);
end;
$patch$;
commit;

begin;
set local lock_timeout='3s';

insert into public.player_title_catalog(id) values ('prestige_pioneer');

-- A zero receipt deliberately closes an old tier that did not win the launch
-- payout. Cosmetics, ranks and future tiers remain independent of this ledger.
create table public.binder_prestige_rewards (
  user_id uuid not null references public.user_profiles(user_id) on delete cascade,
  binder_key text not null,
  stage integer not null check(stage between 1 and 3),
  amount integer not null check(amount between 0 and 18000),
  pending_until timestamptz check(pending_until is null or amount>0),
  historical boolean not null default false,
  recorded_at timestamptz not null default now(),
  primary key(user_id,binder_key,stage)
);
create index prestige_rewards_due on public.binder_prestige_rewards(pending_until)
  where pending_until is not null;
alter table public.binder_prestige_rewards enable row level security;
revoke all on public.binder_prestige_rewards from public,anon,authenticated,service_role;
create trigger account_deletion_write_guard before insert or update or delete on public.binder_prestige_rewards
  for each statement execute function public.guard_deleted_account();
create trigger account_deletion_reference_guard before insert or update on public.binder_prestige_rewards
  for each row execute function public.guard_deleted_account();

-- V5.2. Stable catalogue keys, never player-facing text. The GTA VI budget
-- includes Sunset. Optional editions neither add a slot nor pay another bonus.
create function public.prestige_karas(k text,n bigint,lr bigint,ssr bigint,overlap boolean)
returns integer[] language sql immutable strict set search_path='' as $$
  with budget as (
    select case k
      when 'source:8c6bf3f361e5d70ae6e2d47abdd8fbc5b2f2741f4a34584a25b2c3a3200b9a44' then 4200 -- AESPA
      when 'source:cb1d29fb9044a28db5d398c55620cd84815eac19f8237f9027ac37bd5041471f' then 3200 -- BIGBANG
      when 'series:0dd0e236-2f4d-4410-9e4b-c2f814910724' then 9000 -- Blackout
      when 'source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0' then 5000 -- BLACKPINK
      when 'source:fd18c0649dbfafda037d4a17a1c250274721f3bd3580f808129d96b8b1af7355' then 5000 -- BTS
      when 'series:420dab20-530c-40cd-9829-1c3314e87469' then 9000 -- Christmas
      when 'source:d5ebd7f996e0a159148726310b29b71b9d1fc15a19e1ce93dd05141dfe8bb562' then 3400 -- EXO
      when 'source:59d61dbef3d493da2c5fdea6030ca6265a62cf356a6ddabd5d7c621700c84dad' then 2500 -- GTA VI
      when 'source:3c2e65cb894ce6d25fd46258830af90f60d934a55759cab9a928f35654265109' then 3200 -- ITZY
      when 'source:4c3e464ec3f0399de58c28a91180a29a1598d12458e1f5f3275317e131490322' then 3800 -- K/DA
      when 'source:9d707840b06a30350b0181e6d5b8b7e21bc17618c6de4e08ebb073847ac92eaa' then 16200 -- KPOP
      when 'source:cfbd0c2c235f5eb18824a196c86e1c0dbcc10affdc30bb1c0609c95039640d54' then 3400 -- LE SSERAFIM
      when 'source:e07466837b438afafbe97468ea1f252a09c892b15409e7919caad065da45ff1e' then 5000 -- NEWJEANS
      when 'source:bb0884c7a0de1a04510d7565fc96744ba66ddb81d597577be5c3ea8f7658c43c' then 4000 -- STRAY KIDS
      when 'source:a328ba6b3e02de5abca96dcfb5265dca4d2218569be8bbaf90683efc928f49c2' then 5000 -- TWICE
      else case when n between 1 and 5 then 250*(n::int+1)
        else least(18000,100*round((2400+least(n,200)*40+greatest(n-200,0)*15+
          least(200*lr+100*ssr,3000))/100.0))::int end end total
  ), split as (
    -- Small binders keep their cosmetics at 100%. Only Infinity tiers
    -- pay currency, including for the fixed budgets above and at rollout.
    select total, case when n<=5 then 0
      else round(total*(case when lr>0 and ssr>0 then 0.30 else 0.40 end)/50)::int*50 end first,
      case when lr>0 and ssr>0 then round(total*(case when n<=5 then 0.40 else 0.33 end)/50)::int*50
        else 0 end elite
    from budget
  )
  select case when lr+ssr=0 then array[0,0,0] else
    array[case when overlap then 0 else first end,elite,total-first-elite] end from split
$$;
revoke all on function public.prestige_karas(text,bigint,bigint,bigint,boolean) from public,anon,authenticated,service_role;

-- Use the same distinct required cards for eligibility, UI and payment.
-- A binder equal to its entire category leaves the 100% reward to Completionist.
create or replace function public.binder_prestige_progress(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  with required as materialized (
    select distinct l.card_id from public.catalogue_binder_links l
    where l.binder_key=p_key and l.counts_for_completion
  ), copies as (
    -- One mature copy suffices. A regular LR cannot stand in for an Infinity LR.
    select u.card_id,
      min(coalesce(u.karas_eligible_at,'-infinity')) base_at,
      min(coalesce(u.karas_eligible_at,'-infinity')) filter(where u.is_evolved) lr_at,
      min(coalesce(u.karas_eligible_at,'-infinity')) filter(where u.is_evolved or u.is_shiny) ssr_at
    from public.user_cards u join required r using(card_id)
    where u.user_id=p_player group by u.card_id
  ), counts as (
    select count(*) total,count(o.card_id) owned,
      case when count(c.categorie)=count(*) and min(c.categorie)=max(c.categorie)
        then min(c.categorie) end category,
      count(*) filter(where c.rarete_base='SSR') ssr,
      count(*) filter(where c.rarete_base='SSR' and o.ssr_at is not null) ssr_inf,
      count(*) filter(where c.rarete_base='LR') lr,
      count(*) filter(where c.rarete_base='LR' and o.lr_at is not null) lr_inf,
      max(coalesce(o.base_at,'infinity')) base_due,
      max(coalesce(case when c.rarete_base='LR' then o.lr_at else o.base_at end,'infinity')) elite_due,
      max(coalesce(case c.rarete_base when 'LR' then o.lr_at when 'SSR' then o.ssr_at
        else o.base_at end,'infinity')) master_due
    from required r join public.cards c on c.id=r.card_id left join copies o using(card_id)
  ), prices as (
    select counts.*, public.prestige_karas(p_key,total,lr,ssr,exists(
      select 1 from public.achievement_catalogue a where a.category_enabled and a.condition_value=100
        and a.condition_categorie=category and a.category_size=total
        and a.condition_type='catalog_cards_collected_category_percent')) as amounts,
      ledger.*
    from counts cross join lateral (
      select coalesce(jsonb_object_agg(r.stage,r.amount) filter(where r.pending_until is null),'{}'::jsonb) settled,
        coalesce(jsonb_object_agg(r.stage,r.amount) filter(where r.pending_until is not null),'{}'::jsonb) pending
      from public.binder_prestige_rewards r where r.user_id=p_player and r.binder_key=p_key
    ) ledger
  )
  select case when ssr>0 or lr>0 then jsonb_build_object(
    -- A second rarity can appear after the 40% first payment. Apply the
    -- lifetime ceiling to Master using actual receipts for earlier tiers.
    'karas',array[amounts[1],amounts[2],least(amounts[3],greatest(0,18000
      -coalesce((settled->>'1')::int,(pending->>'1')::int,amounts[1])
      -coalesce((settled->>'2')::int,(pending->>'2')::int,amounts[2])))],
    'settled',settled,'pending',pending,
    'eligibleAt',array[case when base_due>now() then base_due end,
      case when elite_due>now() then elite_due end,case when master_due>now() then master_due end],
    'masterTitleId',(select title_id from public.binder_master_titles where binder_key=p_key),
    'key',p_key,'stage',coalesce(p.stage,0),'first',p.first_card,'second',p.second_card,
    'total',total,'owned',owned,'ssr',ssr,'ssrInfinity',ssr_inf,'lr',lr,'lrInfinity',lr_inf,
    'ready',owned=total and case coalesce(p.stage,0)
      when 0 then true
      when 1 then case when lr=0 then ssr=ssr_inf else lr=lr_inf end
      when 2 then ssr=ssr_inf and lr=lr_inf
      else false end)
    end
  from prices left join public.binder_prestige p on p.user_id=p_player and p.binder_key=p_key
$$;
revoke all on function public.binder_prestige_progress(uuid,text) from public,anon,authenticated,service_role;

create function public.settle_prestige_reward() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  k text;
  level_no integer;
  progress jsonb;
  reward integer;
  due timestamptz;
begin
  if tg_table_name='player_title_unlocks' then
    select completion_key into k from public.player_title_catalog where id=new.title_id;
    level_no:=1;
  else
    k:=new.binder_key;
    level_no:=new.stage;
  end if;
  if k is null or k not like 'series:%' and k not like 'source:%' then return null; end if;
  if exists(select 1 from public.binder_prestige_rewards where user_id=new.user_id and binder_key=k and stage=level_no)
    then return null; end if;
  progress:=public.binder_prestige_progress(new.user_id,k);
  if progress is null or progress->>'owned'<>progress->>'total' then return null; end if;
  reward:=(progress->'karas'->>(level_no-1))::integer;
  if exists(select 1 from auth.users u where u.id=new.user_id and
    (to_jsonb(u)->>'banned_until')::timestamptz>now()) then reward:=0; end if;
  if reward>0 then due:=(progress->'eligibleAt'->>(level_no-1))::timestamptz; end if;
  insert into public.binder_prestige_rewards(user_id,binder_key,stage,amount,pending_until)
    values(new.user_id,k,level_no,reward,due) on conflict do nothing;
  if found and reward>0 and due is null then
    perform public.credit_karas(new.user_id,reward);
    perform public.advance_player_progress(new.user_id,'karas_earned',reward);
  end if;
  return null;
end;
$$;
revoke all on function public.settle_prestige_reward() from public,anon,authenticated,service_role;

-- Wake only affected receipts on acquisition, even if the player already
-- owns the permanent title. A missing requirement sleeps until replaced.
do $wake$
declare
  src text:=pg_get_functiondef('public.on_cards_check_completion_titles()'::regprocedure);
  marker text:='if acquired is null then return null; end if;';
begin
  if strpos(src,marker)=0 then raise exception 'PRESTIGE_WAKE_DRIFT'; end if;
  execute replace(src,marker,marker||$part$
    update public.binder_prestige_rewards r set pending_until=now()
    from unnest(owners,acquired) n(user_id,card_id)
    join public.catalogue_binder_links l using(card_id)
    where r.user_id=n.user_id and r.binder_key=l.binder_key and l.counts_for_completion
      and r.pending_until>now();
  $part$);
end;
$wake$;

-- Same profile-first locking order as market/trade settlement. Re-read
-- ownership under lock and consume the reservation in the credit transaction.
create function public.process_pending_prestige_karas() returns void
language plpgsql set search_path='' as $$
declare
  item record;
  progress jsonb;
  due timestamptz;
begin
  for item in
    select r.* from public.binder_prestige_rewards r
    join public.user_profiles p using(user_id)
    join auth.users u on u.id=r.user_id
    where r.pending_until<=now() and (to_jsonb(u)->>'deleted_at') is null
      and coalesce((to_jsonb(u)->>'banned_until')::timestamptz,'-infinity')<=now()
    order by r.pending_until,r.user_id,r.binder_key,r.stage
    limit 100 for update of p,r skip locked
  loop
    progress:=public.binder_prestige_progress(item.user_id,item.binder_key);
    due:=case when progress is null then 'infinity'::timestamptz
      else (progress->'eligibleAt'->>(item.stage-1))::timestamptz end;
    update public.binder_prestige_rewards set pending_until=due
      where user_id=item.user_id and binder_key=item.binder_key and stage=item.stage
        and pending_until<=now();
    if found and due is null then
      perform public.credit_karas(item.user_id,item.amount);
      perform public.advance_player_progress(item.user_id,'karas_earned',item.amount);
    end if;
  end loop;
end;
$$;
revoke all on function public.process_pending_prestige_karas() from public,anon,authenticated,service_role;
select cron.schedule('prestige-pending-karas','* * * * *','select public.process_pending_prestige_karas()');

do $export$
declare src text:=pg_get_functiondef('public.build_data_export(uuid,uuid)'::regprocedure);
begin
  if array_length(string_to_array(src,'return result;'),1)<>2 then raise exception 'PRESTIGE_REWARD_EXPORT_DRIFT'; end if;
  execute replace(src,'return result;',$add$
    result:=result||jsonb_build_object('binder_prestige_rewards',coalesce(
      (select jsonb_agg(to_jsonb(r)-'user_id' order by r.binder_key,r.stage)
       from public.binder_prestige_rewards r where r.user_id=p_user_id),'[]'::jsonb));
    return result;
  $add$);
end;
$export$;

-- Cut over at one consistent ownership boundary. Previous completion-title
-- migration already backfilled the candidates. Recheck live holdings, since
-- players may have traded since that migration. Never advance cosmetic ranks.
lock table public.user_cards,public.binder_prestige in share row exclusive mode;
create trigger prestige_reward_completion after insert on public.player_title_unlocks
  for each row when (left(new.title_id,5)='full_') execute function public.settle_prestige_reward();
create trigger prestige_reward_stage after insert or update of stage on public.binder_prestige
  for each row execute function public.settle_prestige_reward();

do $launch$
declare payment record;
begin
  for payment in
    with candidates as materialized (
      select u.user_id,t.completion_key k,
        coalesce((to_jsonb(a)->>'banned_until')::timestamptz>now(),false)
        or (to_jsonb(a)->>'deleted_at') is not null banned,
        public.binder_prestige_progress(u.user_id,t.completion_key) j
      from public.player_title_unlocks u join public.player_title_catalog t on t.id=u.title_id
      join auth.users a on a.id=u.user_id
      where t.completion_key like 'source:%' or t.completion_key like 'series:%'
    ), ready as (
      select user_id,k,banned,j,
        case when j->>'lr'=j->>'lrInfinity' and j->>'ssr'=j->>'ssrInfinity' then 3
          when j->>'lr'=j->>'lrInfinity' and (j->>'lr')::int>0 and (j->>'ssr')::int>0 then 2
          else 1 end last_stage
      from candidates where j->>'total'=j->>'owned'
    ), amounts as (
      select user_id,k,banned,stage,(j->'karas'->>(stage-1))::int reward,
        (j->'eligibleAt'->>(stage-1))::timestamptz due
      from ready cross join lateral generate_series(1,last_stage) stage
      where stage<>2 or ((j->>'lr')::int>0 and (j->>'ssr')::int>0)
    ), ranked as (
      select user_id,k,banned,row_number() over(partition by user_id order by sum(reward) desc,k) place
      from amounts group by user_id,k,banned
    ), receipts as (
      insert into public.binder_prestige_rewards(user_id,binder_key,stage,amount,historical,pending_until)
        select user_id,k,stage,case when place=1 and not banned then reward else 0 end,true,
          case when place=1 and not banned and reward>0 then due end
        from amounts join ranked using(user_id,k,banned)
        on conflict do nothing returning user_id,amount,pending_until
    )
    select user_id,coalesce(sum(amount) filter(where pending_until is null),0)::int total from receipts group by user_id order by user_id
  loop
    if exists(select 1 from auth.users a where a.id=payment.user_id
      and coalesce((to_jsonb(a)->>'banned_until')::timestamptz,'-infinity')<=now()
      and (to_jsonb(a)->>'deleted_at') is null) then
      insert into public.player_title_unlocks(user_id,title_id)
        values(payment.user_id,'prestige_pioneer') on conflict do nothing;
      if payment.total>0 then
        perform public.credit_karas(payment.user_id,payment.total);
        perform public.advance_player_progress(payment.user_id,'karas_earned',payment.total);
      end if;
    end if;
  end loop;
end;
$launch$;
commit;

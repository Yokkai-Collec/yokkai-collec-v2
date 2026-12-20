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
  historical boolean not null default false,
  recorded_at timestamptz not null default now(),
  primary key(user_id,binder_key,stage)
);
alter table public.binder_prestige_rewards enable row level security;
revoke all on public.binder_prestige_rewards from public,anon,authenticated,service_role;
create trigger account_deletion_write_guard before insert or update or delete on public.binder_prestige_rewards
  for each statement execute function public.guard_deleted_account();
create trigger account_deletion_reference_guard before insert or update on public.binder_prestige_rewards
  for each row execute function public.guard_deleted_account();

-- Apply K-pop, K/DA and GTA VI budgets by stable key before
-- pricing small binders. Only distinct required cards count, including Sunset in GTA VI.
create function public.prestige_karas(k text,n bigint,lr bigint,ssr bigint,overlap boolean)
returns integer[] language sql immutable strict set search_path='' as $$
  with budget as (
    select case k
      when 'source:8c6bf3f361e5d70ae6e2d47abdd8fbc5b2f2741f4a34584a25b2c3a3200b9a44' then 4200 -- AESPA
      when 'source:cb1d29fb9044a28db5d398c55620cd84815eac19f8237f9027ac37bd5041471f' then 3200 -- BIGBANG
      when 'source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0' then 5000 -- BLACKPINK
      when 'source:fd18c0649dbfafda037d4a17a1c250274721f3bd3580f808129d96b8b1af7355' then 5000 -- BTS
      when 'source:d5ebd7f996e0a159148726310b29b71b9d1fc15a19e1ce93dd05141dfe8bb562' then 3400 -- EXO
      when 'source:3c2e65cb894ce6d25fd46258830af90f60d934a55759cab9a928f35654265109' then 3200 -- ITZY
      when 'source:4c3e464ec3f0399de58c28a91180a29a1598d12458e1f5f3275317e131490322' then 1500 -- K/DA
      when 'source:9d707840b06a30350b0181e6d5b8b7e21bc17618c6de4e08ebb073847ac92eaa' then 16200 -- KPOP
      when 'source:cfbd0c2c235f5eb18824a196c86e1c0dbcc10affdc30bb1c0609c95039640d54' then 3400 -- LE SSERAFIM
      when 'source:e07466837b438afafbe97468ea1f252a09c892b15409e7919caad065da45ff1e' then 5000 -- NEWJEANS
      when 'source:bb0884c7a0de1a04510d7565fc96744ba66ddb81d597577be5c3ea8f7658c43c' then 4000 -- STRAY KIDS
      when 'source:a328ba6b3e02de5abca96dcfb5265dca4d2218569be8bbaf90683efc928f49c2' then 5000 -- TWICE
      when 'source:59d61dbef3d493da2c5fdea6030ca6265a62cf356a6ddabd5d7c621700c84dad' then 1000 -- GTA VI
      else case when n between 1 and 5 then 150*n::int
        when k='series:0dd0e236-2f4d-4410-9e4b-c2f814910724' then 9000 -- Blackout
        when k='series:420dab20-530c-40cd-9829-1c3314e87469' then 9000 -- Christmas
        else least(18000,100*round((2400+least(n,200)*40+greatest(n-200,0)*15+
          least(200*lr+100*ssr,3000))/100.0))::int end end total
  ), split as (
    -- Preserve the category deduction before moving the Master share.
    select total, case when n<=5 then 0
      else round(total*(case when lr>0 and ssr>0 then 0.30 else 0.40 end)/50)::int*50 end first,
      case when lr>0 and ssr>0 then round(total*(case when n<=5 then 0.40 else 0.33 end)/50)::int*50
        else 0 end elite
    from budget
  )
  select case public.binder_prestige_limit(n,lr,ssr)
    when 0 then array[0,0,0]
    when 1 then array[total - case when overlap then first else 0 end,0,0]
    when 2 then array[case when overlap then 0 else first end,total-first,0]
    else array[case when overlap then 0 else first end,elite,total-first-elite] end from split
$$;
revoke all on function public.prestige_karas(text,bigint,bigint,bigint,boolean) from public,anon,authenticated,service_role;

-- Use the same distinct required cards for eligibility, UI and payment.
-- A binder equal to its entire category leaves the 100% reward to Completionist.
create function public.binder_prestige_progress_for_cards(p_player uuid,p_key text,p_required uuid[])
returns jsonb language sql stable set search_path='' as $$
  with required as materialized (
    select distinct card_id from unnest(p_required) as r(card_id)
  ), copies as (
    select u.card_id,bool_or(u.is_evolved) evolved,bool_or(u.is_shiny) shiny
    from public.user_cards u join required r using(card_id)
    where u.user_id=p_player group by u.card_id
  ), counts as (
    select count(*) total,count(o.card_id) owned,
      case when count(c.categorie)=count(*) and min(c.categorie)=max(c.categorie)
        then min(c.categorie) end category,
      count(*) filter(where c.rarete_base='SSR') ssr,
      count(*) filter(where c.rarete_base='SSR' and (o.evolved or o.shiny)) ssr_inf,
      count(*) filter(where c.rarete_base='LR') lr,
      count(*) filter(where c.rarete_base='LR' and o.evolved) lr_inf
    from required r join public.cards c on c.id=r.card_id left join copies o using(card_id)
  ), prices as (
    select counts.*, public.binder_prestige_limit(total,lr,ssr) max_stage,
      public.prestige_karas(p_key,total,lr,ssr,exists(
      select 1 from public.achievement_catalogue a where a.category_enabled and a.condition_value=100
        and a.condition_categorie=category and a.category_size=total
        and a.condition_type='catalog_cards_collected_category_percent')) as amounts,
      (select coalesce(jsonb_object_agg(r.stage,r.amount),'{}'::jsonb)
        from public.binder_prestige_rewards r where r.user_id=p_player and r.binder_key=p_key) settled
    from counts
  )
  select case when max_stage>0 then jsonb_build_object(
    -- A catalogue expansion can open a tier whose share was already paid.
    -- Count earlier receipts against the current binder budget.
    'karas',array[amounts[1],
      least(amounts[2],greatest(0,amounts[1]+amounts[2]+amounts[3]-coalesce((settled->>'1')::int,amounts[1]))),
      least(amounts[3],greatest(0,amounts[1]+amounts[2]+amounts[3]
        -coalesce((settled->>'1')::int,amounts[1])-coalesce((settled->>'2')::int,amounts[2])))],
    'settled',settled,
    'maxStage',max_stage,
    'masterTitleId',(select title_id from public.binder_master_titles where binder_key=p_key and max_stage=3),
    'key',p_key,'stage',coalesce(p.stage,0),'first',p.first_card,'second',p.second_card,
    'total',total,'owned',owned,'ssr',ssr,'ssrInfinity',ssr_inf,'lr',lr,'lrInfinity',lr_inf,
    'ready',owned=total and coalesce(p.stage,0)<max_stage and case coalesce(p.stage,0)
      when 0 then true
      when 1 then lr=lr_inf
      when 2 then ssr=ssr_inf and lr=lr_inf
      else false end)
    end
  from prices left join public.binder_prestige p on p.user_id=p_player and p.binder_key=p_key
$$;
revoke all on function public.binder_prestige_progress_for_cards(uuid,text,uuid[]) from public,anon,authenticated,service_role;

create or replace function public.binder_prestige_progress(p_player uuid,p_key text)
returns jsonb language sql stable set search_path='' as $$
  select public.binder_prestige_progress_for_cards(p_player,p_key,array(
    select l.card_id from public.catalogue_binder_links l
    where l.binder_key=p_key and l.counts_for_completion
  ))
$$;
revoke all on function public.binder_prestige_progress(uuid,text) from public,anon,authenticated,service_role;

create function public.settle_prestige_reward() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  k text;
  level_no integer;
  progress jsonb;
  reward integer;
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
  insert into public.binder_prestige_rewards(user_id,binder_key,stage,amount)
    values(new.user_id,k,level_no,reward) on conflict do nothing;
  if found and reward>0 then
    perform public.credit_karas(new.user_id,reward);
    perform public.advance_player_progress(new.user_id,'karas_earned',reward);
  end if;
  return null;
end;
$$;
revoke all on function public.settle_prestige_reward() from public,anon,authenticated,service_role;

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
    -- When the catalogue cache is stale the view resolves live associations.
    -- Resolve them once for the whole rollout, not once per title holder.
    with required as materialized (
      select l.binder_key,array_agg(l.card_id) ids
      from public.catalogue_binder_links l where l.counts_for_completion
      group by l.binder_key
    ), candidates as materialized (
      select u.user_id,t.completion_key k,
        coalesce((to_jsonb(a)->>'banned_until')::timestamptz>now(),false)
        or (to_jsonb(a)->>'deleted_at') is not null banned,
        public.binder_prestige_progress_for_cards(u.user_id,t.completion_key,r.ids) j
      from public.player_title_unlocks u join public.player_title_catalog t on t.id=u.title_id
      join required r on r.binder_key=t.completion_key
      join auth.users a on a.id=u.user_id
      where (t.completion_key like 'source:%' or t.completion_key like 'series:%')
        -- A deletion can be pending while the profile and Auth row still exist.
        and not exists(select 1 from public.account_deletion_log d where d.user_id=u.user_id)
    ), ready as (
      select user_id,k,banned,j,
        case when (j->>'maxStage')::int=3 and j->>'lr'=j->>'lrInfinity' and j->>'ssr'=j->>'ssrInfinity' then 3
          when (j->>'maxStage')::int>=2 and j->>'lr'=j->>'lrInfinity' then 2
          else 1 end last_stage
      from candidates where j->>'total'=j->>'owned'
    ), amounts as (
      select user_id,k,banned,stage,(j->'karas'->>(stage-1))::int reward
      from ready cross join lateral generate_series(1,last_stage) stage
    ), ranked as (
      select user_id,k,banned,row_number() over(partition by user_id order by sum(reward) desc,k) place
      from amounts group by user_id,k,banned
    ), receipts as (
      insert into public.binder_prestige_rewards(user_id,binder_key,stage,amount,historical)
        select user_id,k,stage,case when place=1 and not banned then reward else 0 end,true
        from amounts join ranked using(user_id,k,banned)
        on conflict do nothing returning user_id,amount
    )
    select user_id,sum(amount)::int total from receipts group by user_id order by user_id
  loop
    if exists(select 1 from auth.users a where a.id=payment.user_id
      and coalesce((to_jsonb(a)->>'banned_until')::timestamptz,'-infinity')<=now()
      and (to_jsonb(a)->>'deleted_at') is null
      and not exists(select 1 from public.account_deletion_log d where d.user_id=a.id)) then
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

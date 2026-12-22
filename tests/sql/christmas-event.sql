begin;
do $test$
declare
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  late_viewer uuid := gen_random_uuid();
  buyer uuid := gen_random_uuid();
  pro_player uuid := gen_random_uuid();
  new_player uuid := gen_random_uuid();
  bulk_purchase uuid := gen_random_uuid();
  back_collector uuid := gen_random_uuid();
  sync_state jsonb;
  req uuid := gen_random_uuid();
  purchased_pack uuid;
  pack_ids uuid[];
  batch_result jsonb;
  tree_pack uuid;
  milestone_percent integer;
  result jsonb;
  before_balance integer;
  regular_bonus integer;
  decision_remaining integer;
  gift_state jsonb;
  gift_day integer;
  hit_seed integer;
  roll double precision;
  free_pack uuid;
  today date := public.christmas_day(clock_timestamp());
  christmas_binder constant text := 'series:420dab20-530c-40cd-9829-1c3314e87469';
  makima_binder text;
  owned_christmas_editions integer;
begin
  insert into auth.users(id,raw_user_meta_data)
  values(alice,'{"pseudo":"NoelTestAvent"}'),(bob,'{"pseudo":"NoelTestSapin"}'),
    (viewer,'{"pseudo":"NoelTestAuto"}'),(late_viewer,'{"pseudo":"NoelTestLate"}'),
    (buyer,'{"pseudo":"NoelTestAcheteur"}'),(pro_player,'{"pseudo":"NoelTestPro"}'),
    (back_collector,'{"pseudo":"NoelTestCollection"}');
  alter table auth.users add column if not exists created_at timestamptz;
  insert into auth.users(id,raw_user_meta_data,created_at)
  values(new_player,'{"pseudo":"NoelTestNew"}',clock_timestamp());
  update public.user_profiles set karas_balance=20000 where user_id in (alice,bob);
  update public.christmas_event set tree_total=0, tree_donated_total=0 where singleton;
  assert (select count(*)=10 and bool_and(rarete_base='LR')
    from public.cards where source='manual' and source_id like 'christmas-%' and event_only);
  assert (select price=2500 and for_sale and event_only and kind='back'
    from public.card_cosmetic_offers where id='christmas_star');
  perform set_config('request.jwt.claim.sub',alice::text,true);
  gift_state := public.get_christmas_event()->'gifts';
  assert jsonb_array_length(gift_state)=15;
  assert not exists(select from jsonb_array_elements(gift_state) g where g ? 'reward' or g ? 'karas');
  assert not has_function_privilege('authenticated','public.christmas_advent_rewards()','execute');
  assert not has_function_privilege('authenticated','public.credit_christmas_free_packs(uuid,date,date)','execute');
  assert public.christmas_day('2026-12-10 19:59:59 Europe/Paris') = date '2026-12-09';
  assert public.christmas_day('2026-12-10 20:00:00 Europe/Paris') = date '2026-12-10';
  assert public.christmas_reset_at(date '2026-12-10') = timestamptz '2026-12-10 19:00:00 UTC';
  assert public.christmas_reset_at(date '2026-10-25') = timestamptz '2026-10-25 19:00:00 UTC';
  assert public.christmas_reset_at(date '2026-10-24') = timestamptz '2026-10-24 18:00:00 UTC';
  assert not has_function_privilege('authenticated','public.christmas_pack_lr_rate()','execute');
  assert abs(1 - power(1 - public.christmas_pack_lr_rate(), 60) - 0.2) < 1e-12;
  assert abs(1 - power(1 - public.christmas_pack_lr_rate(), 75) - (1 - power(0.8, 1.25))) < 1e-12;
  assert (public.get_christmas_event()->>'lrRatePerPack')::double precision = public.christmas_pack_lr_rate();
  update public.christmas_event set starts_on=today, ends_on=today+15 where singleton;
  begin
    perform public.christmas_event_action('gift',15,gen_random_uuid());
    raise exception 'Unlocked early';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_GIFT_LOCKED',sqlerrm; end;
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Tree unlocked early';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
  update public.christmas_event set starts_on=today-14, ends_on=today+1 where singleton;
  -- A legacy Kara gift can be replaced once. Requests for the same day don't duplicate credit.
  insert into public.christmas_advent_claims(user_id,day) values(alice,1);
  insert into public.christmas_advent_claims(user_id,day,granted_reward)
    values(bob,15,'{"kind":"regular_lr","quantity":1,"cosmeticId":null}');
  regular_bonus := (public.get_regular_pack_status()->>'bonus')::integer;
  decision_remaining := (public.get_decision_pack_status()->>'remaining')::integer;
  gift_state := public.christmas_event_action('gift',1,gen_random_uuid())->'gifts';
  assert gift_state->0->'reward' @> '{"kind":"regular","quantity":10}'::jsonb;
  assert not gift_state->1 ? 'reward';
  perform public.christmas_event_action('gift',1,gen_random_uuid());
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  perform public.christmas_event_action('gift',2,gen_random_uuid());
  perform public.christmas_event_action('gift',2,gen_random_uuid());
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id='showcase_frost_ssr');
  -- Leave only one standard back unowned. The Christmas back must never be selected.
  insert into public.card_cosmetic_purchases(user_id, cosmetic_id, price_paid)
    select alice, id, 0 from public.card_cosmetic_offers
    where kind='back' and for_sale and not event_only and id not in ('astral_atlas','christmas_star');
  for gift_day in 3..14 loop
    perform public.christmas_event_action('gift',gift_day,gen_random_uuid());
  end loop;
  gift_state := public.get_christmas_event()->'gifts';
  assert gift_state->2->'reward' @> '{"kind":"decision","quantity":2}'::jsonb;
  assert gift_state->3->'reward' @> '{"kind":"cosmetic","quantity":1,"cosmeticId":"cracked_glass_lr"}'::jsonb;
  assert gift_state->4->'reward' @> '{"kind":"karas","quantity":500}'::jsonb;
  assert gift_state->5->'reward' @> '{"kind":"christmas","quantity":1}'::jsonb;
  assert gift_state->7->'reward' @> '{"kind":"cosmetic","quantity":1,"cosmeticId":"showcase_love_lr"}'::jsonb;
  assert gift_state->9->'reward' @> '{"kind":"karas","quantity":1000}'::jsonb;
  assert gift_state->10->'reward' @> '{"kind":"back","quantity":1,"cosmeticId":"astral_atlas"}'::jsonb;
  assert gift_state->12->'reward' @> '{"kind":"karas","quantity":2000}'::jsonb;
  assert gift_state->13->'reward' @> '{"kind":"regular_ssr","quantity":1}'::jsonb;
  foreach gift_day in array array[3,4,5,6,8,10,11,13,14] loop
    perform public.christmas_event_action('gift',gift_day,gen_random_uuid());
  end loop;
  assert (select karas_balance=23500 from public.user_profiles where user_id=alice);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  assert (select packs_remaining=0 and granted_kind='cosmetic' from public.christmas_advent_claims
    where user_id=alice and day=8);
  assert (public.get_decision_pack_status()->>'remaining')::integer=decision_remaining+2;
  assert (select count(*)=1 from public.christmas_packs
    where user_id=alice and kind='christmas' and advent_gift and opened_cards is null);
  assert (public.get_christmas_event()->>'packPurchaseLimit')::integer=3;
  assert not exists(select from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id in ('violet_dusk','christmas_frame_lr'));
  assert public.get_christmas_event()->'treeSsrPacks'='[1]'::jsonb;
  begin
    perform public.open_tree_ssr_pack(2);
    assert false, 'Advent cannot grant the double SSR pack';
  exception when raise_exception then assert sqlerrm='PACK_NOT_READY', sqlerrm;
  end;
  result := public.open_tree_ssr_pack(1);
  assert jsonb_array_length(result)=5 and result->0->>'rarity'='SSR';
  assert (select count(*)=5 from jsonb_array_elements(result) r
    join public.cards c on c.id=(r->>'id')::uuid where not c.event_only);
  perform public.christmas_event_action('gift',14,gen_random_uuid());
  assert public.get_christmas_event()->'treeSsrPacks'='[]'::jsonb;
  assert (select count(*)=1 from public.regular_pack_openings where opened_by=alice and source='christmas_advent');
  begin
    perform public.open_tree_ssr_pack(1);
    assert false, 'Advent SSR pack opened twice';
  exception when raise_exception then assert sqlerrm='PACK_NOT_READY', sqlerrm;
  end;
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id='showcase_love_lr');
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id='cracked_glass_lr');
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id='astral_atlas');
  assert not exists(select from public.card_cosmetic_purchases where user_id=alice and cosmetic_id='christmas_star');
  assert (public.get_christmas_event()->'gifts'->10)=gift_state->10;
  insert into public.card_cosmetic_purchases(user_id, cosmetic_id, price_paid)
    select back_collector, id, 0 from public.card_cosmetic_offers
    where kind='back' and for_sale and not event_only and id<>'christmas_star';
  perform set_config('request.jwt.claim.sub',back_collector::text,true);
  select karas_balance into before_balance from public.user_profiles where user_id=back_collector;
  gift_state := public.christmas_event_action('gift',11,gen_random_uuid())->'gifts';
  assert gift_state->10->'reward' @> '{"kind":"karas","quantity":1200}'::jsonb;
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  assert (select karas_balance=before_balance+1200 from public.user_profiles where user_id=back_collector);
  assert not exists(select from public.card_cosmetic_purchases where user_id=back_collector and cosmetic_id='christmas_star');
  perform set_config('request.jwt.claim.sub',alice::text,true);
  assert public.get_christmas_event()->>'discordVerified'='false';
  begin
    perform public.christmas_event_action('gift',15,gen_random_uuid());
    raise exception 'Unverified player got a Gold Pack';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_DISCORD_REQUIRED',sqlerrm; end;
  assert not exists(select from public.christmas_advent_claims where user_id=alice and day=15);
  insert into public.discord_reward_claims(user_id,discord_id)
    values(alice,'100000000000000001'),(bob,'100000000000000002');
  assert public.get_christmas_event()->>'discordVerified'='true';
  gift_state := public.christmas_event_action('gift',15,gen_random_uuid())->'gifts';
  assert gift_state->14 @> '{"claimed":true,"reward":{"kind":"regular_lr","quantity":1}}'::jsonb;
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  assert (public.get_christmas_event()->>'goldPacks')::integer=1;
  assert not exists(select from public.christmas_packs where user_id=alice and kind='advent');
  result := public.open_gold_pack();
  assert jsonb_array_length(result)=5;
  assert (select rarete_base='LR' and not event_only from public.cards where id=(result->0->>'id')::uuid);
  assert not exists(select 1 from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.event_only);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  assert (public.get_christmas_event()->>'goldPacks')::integer=0;
  begin
    perform public.open_gold_pack();
    assert false, 'Gold Pack opened twice';
  exception when raise_exception then
    assert sqlerrm = 'PACK_NOT_READY';
  end;
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  assert (select granted_kind='regular_lr' and packs_remaining=0
    from public.christmas_advent_claims where user_id=alice and day=15);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  perform public.christmas_event_action('buy',0,req);
  perform public.christmas_event_action('buy',0,req);
  -- The Gold Pack may independently complete a catalogue binder. Keep the
  -- exact Advent balance and the one-and-only purchase debit under test.
  assert (select karas_balance=23350+coalesce((select sum(amount) from public.binder_prestige_rewards where user_id=alice),0) from public.user_profiles where user_id=alice);
  select id into strict purchased_pack from public.christmas_packs
  where user_id=alice and kind='christmas' and free_day is null and not advent_gift;
  -- Set the random seed for the hit path and verify the full persisted opening.
  for seed in 0..10000 loop
    perform setseed(seed / 10000.0);
    if random() < public.christmas_pack_lr_rate() then
      hit_seed := seed;
      exit;
    end if;
  end loop;
  assert hit_seed is not null;
  perform setseed(hit_seed / 10000.0);
  result := public.open_christmas_booster(purchased_pack);
  assert result=public.open_christmas_booster(purchased_pack);
  assert jsonb_array_length(result)=3 and (
    select count(distinct c.id)=3 and count(*) filter (
      where c.event_only and c.rarete_base='LR' and c.source_id like 'christmas-%'
    )=1 and count(*) filter (where not c.event_only and c.rarete_base in ('C','R','SR'))=2
    from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
  );
  assert (
    select count(*)=10 and bool_and(upper(c.nom) like '% (CHRISTMAS)')
    from public.catalogue_event_binder_links l join public.cards c on c.id=l.card_id
    where l.binder_key=christmas_binder and l.counts_for_completion
  ), 'Christmas editions must have their own names and counting binder';
  assert not exists(
    select 1
    from public.catalogue_event_binder_links e
    join public.catalogue_binder_links l on l.card_id=e.card_id
    where e.binder_key=christmas_binder and l.binder_key<>christmas_binder and l.counts_for_completion
  ), 'Christmas editions cannot advance other binders';
  select count(distinct u.card_id) into owned_christmas_editions
  from public.user_cards u join public.catalogue_event_binder_links l on l.card_id=u.card_id
  where u.user_id=alice and l.binder_key=christmas_binder;
  assert owned_christmas_editions>0;
  assert exists(
    select 1 from jsonb_array_elements(public.get_binder_albums_page(null,'Christmas','',false,0,72)->'items') a
    where a->>'license'='Christmas' and (a->>'total')::integer=10
      and (a->>'owned')::integer=owned_christmas_editions
  ), 'The Christmas album must include all ten editions and count distinct owned cards';
  result := public.get_binder_cards_page(null,christmas_binder,'','','',false,0,24,'rarity');
  assert (result->>'binderTotal')::integer=10 and (result->>'binderOwned')::integer=owned_christmas_editions;
  select l.binder_key into strict makima_binder
  from public.catalogue_binder_links l join public.cards c on c.id=l.card_id
  where c.source_id='christmas-makima' and lower(l.source_license)='chainsaw man'
    and not l.counts_for_completion;
  result := public.get_binder_cards_page(null,makima_binder,'','','',false,0,24,'rarity');
  assert (result->>'binderTotal')::integer=1 and (result->>'binderOwned')::integer=(
    select count(distinct u.card_id)
    from public.user_cards u join public.catalogue_binder_links l on l.card_id=u.card_id
    where u.user_id=alice and l.binder_key=makima_binder and l.counts_for_completion
  ), 'A base Makima drawn from a pack counts, while the Christmas edition does not';
  assert exists(
    select 1 from jsonb_array_elements(result->'items') item
    where upper(item->>'name')='MAKIMA (CHRISTMAS)' and item->>'countsForCompletion'='false'
  ), 'Makima Christmas remains visible under Chainsaw Man without counting towards it';
  -- Daily grants are idempotent and only paid packs count toward purchases.
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  update public.user_profiles set karas_balance=0 where user_id=buyer;
  assert public.get_christmas_event() @> '{"packPrice":150,"packPurchaseLimit":3,"freePacksToday":1,"nextResetAt":null}'::jsonb;
  assert jsonb_array_length(public.get_christmas_event()->'packs')=15;
  begin
    perform public.christmas_event_action('buy',2,gen_random_uuid());
    raise exception 'Accepted a purchase without enough Karas';
  exception when raise_exception then assert sqlerrm='INSUFFICIENT_KARAS',sqlerrm; end;
  begin
    perform public.christmas_event_action('buy',4,gen_random_uuid());
    raise exception 'Accepted a purchase above the order limit';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_INVALID_AMOUNT',sqlerrm; end;
  assert (select count(*)=15 from public.christmas_packs where user_id=buyer);
  update public.user_profiles set karas_balance=450 where user_id=buyer;
  assert public.christmas_event_action('buy',2,bulk_purchase) @> '{"packPurchaseLimit":1}'::jsonb;
  perform public.christmas_event_action('buy',3,bulk_purchase);
  assert (select karas_balance=150 from public.user_profiles where user_id=buyer);
  assert (select count(*)=2 from public.christmas_packs where user_id=buyer and request_id=bulk_purchase);
  begin
    perform public.christmas_event_action('buy',2,gen_random_uuid());
    raise exception 'Accepted more than three daily purchases across orders';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_DAILY_LIMIT',sqlerrm; end;
  assert public.christmas_event_action('buy',1,gen_random_uuid()) @> '{"packPurchaseLimit":0}'::jsonb;
  assert (select karas_balance=0 from public.user_profiles where user_id=buyer);
  -- The second before 20:00 belongs to the previous quota.
  update public.christmas_packs set granted_at=public.christmas_reset_at(today)-interval '1 second'
  where user_id=buyer and request_id=bulk_purchase;
  assert public.get_christmas_event() @> '{"packPurchaseLimit":2,"freePacksToday":1}'::jsonb;
  perform public.christmas_event_action('buy',1,bulk_purchase);
  assert public.get_christmas_event() @> '{"packPurchaseLimit":2,"freePacksToday":1}'::jsonb;
  select array_agg(id order by id) into pack_ids from public.christmas_packs
  where user_id=buyer and free_day is not null;
  begin
    perform public.open_christmas_boosters(pack_ids[1:4] || purchased_pack);
    raise exception 'Accepted a pack from another player';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_PACK_NOT_FOUND',sqlerrm; end;
  assert not exists(select from public.christmas_packs where user_id=buyer and opened_cards is not null);
  assert not exists(select from public.user_cards where user_id=buyer);
  begin
    perform public.open_christmas_boosters(pack_ids[1:4] || pack_ids[1]);
    raise exception 'Opened the same pack twice in one batch';
  exception when raise_exception then assert sqlerrm='INVALID_PACK_COUNT',sqlerrm; end;
  batch_result := public.open_christmas_boosters(pack_ids[1:5]);
  assert jsonb_array_length(batch_result)=15 and batch_result=public.open_christmas_boosters(pack_ids[1:5]);
  assert jsonb_array_length(public.open_christmas_boosters(pack_ids[6:15]))=30;
  assert (select count(*)=45 from public.user_cards where user_id=buyer);
  assert jsonb_array_length(public.get_christmas_event()->'packs')=3;

  insert into public.pro_access_grants(user_id,reason) values(pro_player,'Christmas booster test');
  perform set_config('request.jwt.claim.sub',pro_player::text,true);
  assert public.get_christmas_event() @> '{"packPurchaseLimit":3,"freePacksToday":2}'::jsonb;
  assert jsonb_array_length(public.get_christmas_event()->'packs')=30;
  assert (public.get_christmas_event()->>'lrRatePerPack')::double precision = public.christmas_pack_lr_rate();
  select id into strict free_pack from public.christmas_packs
  where user_id=pro_player and free_day=today and free_slot=2;
  perform setseed(0);
  assert random() >= public.christmas_pack_lr_rate();
  perform setseed(0);
  result := public.open_christmas_booster(free_pack);
  assert jsonb_array_length(result)=3 and (
    select count(distinct c.id)=3 and bool_and(not c.event_only and r->>'eventOnly'='false')
    from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
  );
  -- A Pro free pack also hits on a roll that missed under the old Pro rate.
  hit_seed := null;
  for seed in 0..40000 loop
    perform setseed(seed / 40000.0);
    roll := random();
    if roll >= 1 - power(0.8::double precision, 1.0 / 75) and roll < public.christmas_pack_lr_rate() then
      hit_seed := seed;
      exit;
    end if;
  end loop;
  assert hit_seed is not null;
  select id into strict free_pack from public.christmas_packs
  where user_id=pro_player and free_day=today and free_slot=1;
  perform setseed(hit_seed / 40000.0);
  result := public.open_christmas_booster(free_pack);
  assert jsonb_array_length(result)=3 and (
    select count(*) filter (where c.event_only and c.rarete_base='LR' and c.source_id like 'christmas-%')=1
      and count(*) filter (where not c.event_only)=2
    from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
  );
  delete from public.pro_access_grants where user_id=pro_player;
  assert public.get_christmas_event() @> '{"freePacksToday":2}'::jsonb;
  assert jsonb_array_length(public.get_christmas_event()->'packs')=28;
  perform set_config('request.jwt.claim.sub',new_player::text,true);
  assert public.get_christmas_event() @> '{"freePacksToday":1,"packPurchaseLimit":3}'::jsonb;
  assert jsonb_array_length(public.get_christmas_event()->'packs')=1;
  perform set_config('request.jwt.claim.sub',alice::text,true);
  perform public.christmas_event_action('donate',4250,req);
  perform public.christmas_event_action('donate',4250,req);
  assert (select tree_total=4250 from public.christmas_event where singleton);
  perform public.christmas_event_action('donate',6000,gen_random_uuid());
  assert (select tree_goal=250000 and tree_total=10250 and tree_donated_total=10250
    from public.christmas_event where singleton);
  assert (select karas_balance=13100+coalesce((select sum(amount) from public.binder_prestige_rewards where user_id=alice),0) from public.user_profiles where user_id=alice);
  -- Bonus openings use the regular entry points and consume a credit once.
  assert jsonb_array_length(public.open_regular_pack())=5;
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+9;
  assert (select count(*)=3 from public.regular_pack_openings where opened_by=alice and source='christmas_advent');
  result := public.open_decision_pack();
  assert jsonb_array_length(result)=5 and result=public.open_decision_pack();
  assert (public.get_decision_pack_status()->>'remaining')::integer=decision_remaining+1;
  select id into free_pack from public.christmas_packs where user_id=alice and advent_gift order by id limit 1;
  result := public.open_christmas_booster(free_pack);
  assert jsonb_array_length(result)=3 and result=public.open_christmas_booster(free_pack);
  assert public.christmas_purchased_on(alice, today)=1;
  -- Players who claimed the old day 11 keep the corresponding pack credits.
  insert into public.christmas_advent_claims(user_id, day, granted_kind, packs_remaining, granted_reward)
    values (bob, 11, 'regular', 2, '{"kind":"regular","quantity":3,"cosmeticId":null}');
  update public.user_profiles set bonus_regular_packs=bonus_regular_packs+2 where user_id=bob;
  perform set_config('request.jwt.claim.sub',bob::text,true);
  assert (public.get_christmas_event()->'gifts'->10->'reward') @> '{"kind":"regular","quantity":3}'::jsonb;
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  assert (select karas_balance=20000 from public.user_profiles where user_id=bob);
  assert (select not karas_claimed and packs_remaining=2 and granted_kind='regular'
    from public.christmas_advent_claims where user_id=bob and day=11);
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  assert not exists(select from public.christmas_packs where user_id=bob and kind='advent');
  begin
    perform public.open_christmas_booster(purchased_pack);
    raise exception 'Cross-account grant';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_PACK_NOT_FOUND',sqlerrm; end;
  update public.user_profiles set karas_balance=karas_balance+239750 where user_id=bob;
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  sync_state := public.sync_christmas_tree_rewards(25);
  assert sync_state->>'delivered'='false';
  assert sync_state->'event'->'treeMilestonesToReveal'='[]'::jsonb;
  assert not exists(select from public.christmas_tree_reward_receipts where user_id=viewer);
  perform set_config('request.jwt.claim.sub',bob::text,true);
  -- Each community reward unlocks at its exact threshold.
  perform public.christmas_event_action('donate',52249,gen_random_uuid());
  assert public.get_christmas_tree_shop_gift_offers() = array[]::text[];
  assert public.christmas_tree_milestone_notices(array[25,50]) = array[]::integer[];
  begin
    perform public.claim_christmas_tree_shop_gift('showcase_sparkles_ssr');
    raise exception 'Shop gift unlocked early';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
  perform public.christmas_event_action('donate',1,gen_random_uuid());
  assert public.christmas_tree_milestone_notices() = array[25];
  assert public.christmas_tree_milestone_notices(array[25,50]) = array[]::integer[];
  assert public.christmas_tree_milestone_notices() = array[]::integer[];
  assert not (public.sync_christmas_tree_rewards()->'event'->'treeMilestonesClaimed' @> '[25]'::jsonb);
  assert 'showcase_sparkles_ssr' = any(public.get_christmas_tree_shop_gift_offers());
  assert not ('christmas_star' = any(public.get_christmas_tree_shop_gift_offers()));
  assert not ('christmas_frame_lr' = any(public.get_christmas_tree_shop_gift_offers()));
  begin
    perform public.christmas_event_action('tree_milestone',25,gen_random_uuid());
    raise exception 'Old shop gift path still grants an item';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_INVALID_REQUEST',sqlerrm; end;
  begin
    perform public.claim_christmas_tree_shop_gift('christmas_star');
    raise exception 'Event shop item granted as gift';
  exception when raise_exception then assert sqlerrm='COSMETIC_UNAVAILABLE',sqlerrm; end;
  select karas_balance into before_balance from public.user_profiles where user_id=bob;
  perform public.claim_christmas_tree_shop_gift('showcase_sparkles_ssr');
  perform public.claim_christmas_tree_shop_gift('showcase_sparkles_ssr');
  assert (select karas_balance=before_balance from public.user_profiles where user_id=bob);
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=bob and cosmetic_id='showcase_sparkles_ssr');
  assert public.get_christmas_event()->'treeMilestonesClaimed' @> '[25]'::jsonb;
  assert public.get_christmas_tree_shop_gift_offers() = array[]::text[];
  begin
    perform public.claim_christmas_tree_shop_gift('showcase_rain_ssr');
    raise exception 'A second gift was granted';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_GIFT_ALREADY_CLAIMED',sqlerrm; end;

  for milestone_percent in 50..75 by 25 loop
    perform public.christmas_event_action('donate',62499,gen_random_uuid());
    begin
      perform public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid());
      raise exception 'Tree milestone unlocked early';
    exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
    perform public.christmas_event_action('donate',1,gen_random_uuid());
    assert (public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid())->'treeMilestonesClaimed')
      @> jsonb_build_array(milestone_percent);
    perform public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid());
  end loop;
  assert public.christmas_tree_milestone_notices() = array[50,75];
  assert (select bonus_regular_packs=2 from public.user_profiles where user_id=bob);
  assert not exists (select from jsonb_array_elements(public.get_christmas_event()->'packs') p where p->>'kind'='tree');
  assert (public.get_regular_pack_status()->>'bonus')::integer = 2;
  assert public.get_christmas_event()->'treeSsrPacks' = '[1,2]'::jsonb;
  begin
    perform public.christmas_event_action('gift',14,gen_random_uuid());
    assert public.get_christmas_event()->'treeSsrPacks'='[1,1,2]'::jsonb;
    perform public.open_tree_ssr_pack(1);
    assert public.get_christmas_event()->'treeSsrPacks'='[1,2]'::jsonb;
    perform public.open_tree_ssr_pack(1);
    assert public.get_christmas_event()->'treeSsrPacks'='[2]'::jsonb;
    raise sqlstate 'PT400';
  exception when sqlstate 'PT400' then null;
  end;
  begin
    perform public.open_regular_pack();
    assert public.get_christmas_event()->'treeSsrPacks' = '[1,2]'::jsonb;
    raise sqlstate 'PT400';
  exception when sqlstate 'PT400' then null;
  end;
  -- The player may spend the two-SSR variant first.
  for milestone_percent in reverse 75..50 by 25 loop
    result := public.open_tree_ssr_pack(case when milestone_percent = 50 then 1 else 2 end);
    assert jsonb_array_length(result) = 5;
    assert (select count(*) = 5 from jsonb_array_elements(result) r
      join public.cards c on c.id = (r->>'id')::uuid where not c.event_only);
    assert result->0->>'rarity' = 'SSR';
    if milestone_percent = 75 then
      assert result->1->>'rarity' = 'SSR';
      assert result->0->>'id' <> result->1->>'id';
    end if;
    assert (select not regular_pack_pending from public.christmas_tree_milestone_claims c
      where c.user_id = bob and c.milestone = milestone_percent);
    if milestone_percent = 75 then
      assert public.get_christmas_event()->'treeSsrPacks' = '[1]'::jsonb;
    end if;
  end loop;
  assert public.get_christmas_event()->'treeSsrPacks' = '[]'::jsonb;
  begin
    perform public.open_tree_ssr_pack(2);
    assert false, 'A Tree Booster may only be spent once';
  exception when raise_exception then assert sqlerrm = 'PACK_NOT_READY', sqlerrm;
  end;
  assert (public.get_regular_pack_status()->>'bonus')::integer = 2;
  assert (select count(*) = 2 from public.regular_pack_openings where opened_by = bob and source = 'christmas_tree');
  assert (select packs_remaining = 2 from public.christmas_advent_claims where user_id = bob and day = 11);
  perform public.christmas_event_action('donate',62499,gen_random_uuid());
  assert (select tree_total=249999 from public.christmas_event where singleton);
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Tree unlocked below 250000 Karas';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
  perform public.christmas_event_action('donate',1,gen_random_uuid());
  assert (select tree_total=250000 and tree_donated_total=250000 from public.christmas_event where singleton);
  perform public.christmas_event_action('tree',0,gen_random_uuid());
  perform public.christmas_event_action('tree',0,gen_random_uuid());
  select id into strict tree_pack from public.christmas_packs where user_id=bob and kind='tree';
  result:=public.open_christmas_booster(tree_pack);
  assert jsonb_array_length(result)=3 and result=public.open_christmas_booster(tree_pack);
  assert (select count(*)=1 from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.rarete_base='LR' and c.event_only and c.source_id ~ '^(gta-sunset|blackout|christmas)-');
  assert (select count(distinct c.id)=2 from jsonb_array_elements(result) r
    join public.cards c on c.id=(r->>'id')::uuid
    where not c.event_only and c.rarete_base in ('C','R','SR'));
  select karas_balance into before_balance from public.user_profiles where user_id=bob;
  perform public.buy_card_cosmetic('christmas_star',2500,1,gen_random_uuid());
  assert (select karas_balance=before_balance-2500 from public.user_profiles where user_id=bob);
  perform public.set_my_invocation_card_back('christmas_star');
  assert (select cosmetic_id='christmas_star' from public.invocation_card_backs where user_id=bob);

  -- The shop choice is separate from the automatic booster rewards.
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert public.christmas_tree_milestone_notices() = array[25,50,75,100];
  assert public.christmas_tree_milestone_notices(array[25]) = array[50,75,100];
  sync_state := public.sync_christmas_tree_rewards();
  assert sync_state->'event'->'treeMilestonesToReveal'='[]'::jsonb;
  assert sync_state->'event'->'treeSsrPacks'='[]'::jsonb;
  assert sync_state->'event'->>'treeRewardClaimed'='false';
  begin
    perform public.christmas_event_action('tree_milestone',50,gen_random_uuid());
    raise exception 'Unverified player got a guaranteed SSR';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_DISCORD_REQUIRED',sqlerrm; end;
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Unverified player got the guaranteed LR from the tree';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_DISCORD_REQUIRED',sqlerrm; end;
  insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid)
    values(viewer,'astral_atlas',0);
  assert not ('astral_atlas' = any(public.get_christmas_tree_shop_gift_offers()));
  begin
    perform public.claim_christmas_tree_shop_gift('astral_atlas');
    raise exception 'An owned card back was granted twice';
  exception when raise_exception then assert sqlerrm='COSMETIC_ALREADY_OWNED',sqlerrm; end;
  assert 'violet_mist' = any(public.get_christmas_tree_shop_gift_offers());
  perform public.claim_christmas_tree_shop_gift('violet_mist');

  perform set_config('request.jwt.claim.sub',new_player::text,true);
  update public.user_profiles set karas_balance=1 where user_id=new_player;
  perform public.christmas_event_action('donate',1,gen_random_uuid());
  assert (public.get_christmas_event()->>'contributed')::int > 0;
  assert public.sync_christmas_tree_rewards()->'event'->>'treeRewardClaimed'='false';
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Unverified donor got the guaranteed LR';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_DISCORD_REQUIRED',sqlerrm; end;

  perform set_config('request.jwt.claim.sub',viewer::text,true);
  insert into public.discord_reward_claims(user_id,discord_id) values(viewer,'100000000000000003');
  sync_state := public.sync_christmas_tree_rewards();
  assert sync_state->>'delivered'='true';
  assert sync_state->'event'->'treeMilestonesToReveal'='[50,75]'::jsonb;
  assert sync_state->'event'->>'treeRewardClaimed'='false';
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Verified player without a donation got the guaranteed LR';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_DONATION_REQUIRED',sqlerrm; end;

  update public.user_profiles set karas_balance=1 where user_id=viewer;
  perform public.christmas_event_action('donate',1,gen_random_uuid());
  sync_state := public.sync_christmas_tree_rewards();
  assert sync_state->>'delivered'='true';
  assert sync_state->'event'->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert (select count(*)=1 from public.christmas_packs where user_id=viewer and kind='tree');
  assert (select count(*)=2 from public.christmas_tree_milestone_claims
    where user_id=viewer and regular_pack_pending);
  assert (public.get_regular_pack_status()->>'bonus')::integer=0;
  assert sync_state->'event'->'treeSsrPacks'='[1,2]'::jsonb;
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases where user_id=viewer and cosmetic_id='violet_mist');
  sync_state := public.sync_christmas_tree_rewards(25);
  assert sync_state->>'delivered'='false';
  assert sync_state->'event'->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert public.sync_christmas_tree_rewards(25)->'event'->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert public.get_christmas_event()->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert (select count(*)=1 from public.christmas_packs where user_id=viewer and kind='tree');
  assert (select count(*)=2 from public.christmas_tree_milestone_claims
    where user_id=viewer and regular_pack_pending);
  assert (public.get_regular_pack_status()->>'bonus')::integer=0;
  assert (select quantity=1 from public.card_cosmetic_purchases where user_id=viewer and cosmetic_id='violet_mist');

  update public.christmas_event set starts_on=today-15, ends_on=today where singleton;
  assert public.sync_christmas_tree_rewards(50)->'event'->'treeMilestonesToReveal'='[75,100]'::jsonb;
  perform set_config('request.jwt.claim.sub',late_viewer::text,true);
  assert public.sync_christmas_tree_rewards()->'event'->'treeMilestonesToReveal'='[]'::jsonb;
  assert public.christmas_tree_milestone_notices() = array[]::integer[];
  assert not exists(select from public.christmas_packs where user_id=late_viewer);
  assert public.get_christmas_tree_shop_gift_offers() = array[]::text[];
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  assert public.get_christmas_event() @> '{"active":false,"packPurchaseLimit":0}'::jsonb;
  assert (public.get_christmas_event()->>'lrRatePerPack')::double precision = public.christmas_pack_lr_rate();
  assert jsonb_array_length(public.get_christmas_event()->'packs')=3;
  select id into purchased_pack from public.christmas_packs
  where user_id=buyer and opened_cards is null limit 1;
  assert jsonb_array_length(public.open_christmas_booster(purchased_pack))=3;
  assert jsonb_array_length(public.get_christmas_event()->'packs')=2;
end $test$;
rollback;

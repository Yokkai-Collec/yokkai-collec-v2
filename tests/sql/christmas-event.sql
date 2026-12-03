begin;
do $test$
declare
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  late_viewer uuid := gen_random_uuid();
  buyer uuid := gen_random_uuid();
  bulk_purchase uuid := gen_random_uuid();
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
  christmas_binder constant text := 'series:420dab20-530c-40cd-9829-1c3314e87469';
  makima_binder text;
  owned_christmas_editions integer;
begin
  insert into auth.users(id,raw_user_meta_data)
  values(alice,'{"pseudo":"NoelTestAvent"}'),(bob,'{"pseudo":"NoelTestSapin"}'),
    (viewer,'{"pseudo":"NoelTestAuto"}'),(late_viewer,'{"pseudo":"NoelTestLate"}'),
    (buyer,'{"pseudo":"NoelTestAcheteur"}');
  update public.user_profiles set karas_balance=20000 where user_id in (alice,bob);
  update public.christmas_event set tree_total=0, tree_donated_total=0 where singleton;
  assert (select count(*)=10 and bool_and(rarete_base='LR')
    from public.cards where source='manual' and source_id like 'christmas-%' and event_only);
  assert (select price=2500 and for_sale and kind='back'
    from public.card_cosmetic_offers where id='christmas_star');
  perform set_config('request.jwt.claim.sub',alice::text,true);
  gift_state := public.get_christmas_event()->'gifts';
  assert jsonb_array_length(gift_state)=15;
  assert not exists(select from jsonb_array_elements(gift_state) g where g ? 'reward' or g ? 'karas');
  assert not has_function_privilege('authenticated','public.christmas_advent_rewards()','execute');
  update public.christmas_event set starts_on=(now() at time zone 'Europe/Paris')::date,
    ends_on=(now() at time zone 'Europe/Paris')::date+21 where singleton;
  begin
    perform public.christmas_event_action('gift',15,gen_random_uuid());
    raise exception 'Unlocked early';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_GIFT_LOCKED',sqlerrm; end;
  begin
    perform public.christmas_event_action('tree',0,gen_random_uuid());
    raise exception 'Tree unlocked early';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
  update public.christmas_event set starts_on=(now() at time zone 'Europe/Paris')::date-14 where singleton;
  -- A legacy Kara gift can be replaced once. Requests for the same day don't duplicate credit.
  insert into public.christmas_advent_claims(user_id,day) values(alice,1),(bob,15);
  regular_bonus := (public.get_regular_pack_status()->>'bonus')::integer;
  decision_remaining := (public.get_decision_pack_status()->>'remaining')::integer;
  gift_state := public.christmas_event_action('gift',1,gen_random_uuid())->'gifts';
  assert gift_state->0->'reward' @> '{"kind":"regular","quantity":2}'::jsonb;
  assert not gift_state->1 ? 'reward';
  perform public.christmas_event_action('gift',1,gen_random_uuid());
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+2;
  perform public.christmas_event_action('gift',2,gen_random_uuid());
  perform public.christmas_event_action('gift',2,gen_random_uuid());
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=alice and cosmetic_id='showcase_frost_ssr');
  for gift_day in 3..14 loop
    perform public.christmas_event_action('gift',gift_day,gen_random_uuid());
  end loop;
  assert (public.get_christmas_event()->'gifts'->10->'reward') @> '{"kind":"karas","quantity":1000}'::jsonb;
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  assert (select karas_balance=21000 from public.user_profiles where user_id=alice);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  assert (public.get_decision_pack_status()->>'remaining')::integer=decision_remaining+4;
  assert (select count(*)=5 and sum(price_paid)=0 from public.card_cosmetic_purchases where user_id=alice);
  gift_state := public.christmas_event_action('gift',15,gen_random_uuid())->'gifts';
  assert gift_state->14 @> '{"claimed":true,"reward":{"kind":"regular_lr","quantity":1}}'::jsonb;
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+11;
  assert not exists(select from public.christmas_packs where user_id=alice and kind='advent');
  result := public.open_regular_pack();
  assert jsonb_array_length(result)=5;
  assert (select rarete_base='LR' and not event_only from public.cards where id=(result->0->>'id')::uuid);
  assert not exists(select 1 from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.event_only);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  assert (select granted_kind='regular_lr' and packs_remaining=0
    from public.christmas_advent_claims where user_id=alice and day=15);
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+10;
  perform public.christmas_event_action('buy',0,req);
  perform public.christmas_event_action('buy',0,req);
  assert (select karas_balance=20250 from public.user_profiles where user_id=alice);
  select id into strict purchased_pack from public.christmas_packs where user_id=alice and kind='christmas';
  result:=public.open_christmas_booster(purchased_pack);
  assert jsonb_array_length(result)=3 and (
    select count(distinct c.id)=3 and bool_and(c.rarete_base='LR')
    from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.event_only and c.source_id like 'christmas-%'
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
  assert (result->>'binderTotal')::integer=1 and (result->>'binderOwned')::integer=0;
  assert exists(
    select 1 from jsonb_array_elements(result->'items') item
    where upper(item->>'name')='MAKIMA (CHRISTMAS)' and item->>'countsForCompletion'='false'
  ), 'Makima Christmas remains visible under Chainsaw Man without counting towards it';
  -- A batch is charged once, even if a retry reuses the request with a different quantity.
  perform set_config('request.jwt.claim.sub',buyer::text,true);
  update public.user_profiles set karas_balance=2250 where user_id=buyer;
  assert (public.get_christmas_event()->>'packPurchaseLimit')::integer=10;
  perform public.christmas_event_action('buy',3,bulk_purchase);
  perform public.christmas_event_action('buy',4,bulk_purchase);
  assert (select karas_balance=0 from public.user_profiles where user_id=buyer);
  assert (select count(*)=3 from public.christmas_packs where user_id=buyer and request_id=bulk_purchase);
  begin
    perform public.christmas_event_action('buy',2,gen_random_uuid());
    raise exception 'Accepted a purchase without enough Karas';
  exception when raise_exception then assert sqlerrm='INSUFFICIENT_KARAS',sqlerrm; end;
  begin
    perform public.christmas_event_action('buy',11,gen_random_uuid());
    raise exception 'Accepted a purchase above the order limit';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_INVALID_AMOUNT',sqlerrm; end;
  assert (select count(*)=3 from public.christmas_packs where user_id=buyer);
  update public.user_profiles set karas_balance=9000 where user_id=buyer;
  perform public.christmas_event_action('buy',10,gen_random_uuid());
  perform public.christmas_event_action('buy',2,gen_random_uuid());
  select array_agg(id order by id) into pack_ids from public.christmas_packs where user_id=buyer;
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
  assert jsonb_array_length(public.get_christmas_event()->'packs')=0;
  perform set_config('request.jwt.claim.sub',alice::text,true);
  perform public.christmas_event_action('donate',4250,req);
  perform public.christmas_event_action('donate',4250,req);
  assert (select tree_total=4250 from public.christmas_event where singleton);
  perform public.christmas_event_action('donate',6000,gen_random_uuid());
  assert (select tree_goal=250000 and tree_total=10250 and tree_donated_total=10250
    from public.christmas_event where singleton);
  assert (select karas_balance=10000 from public.user_profiles where user_id=alice);
  -- Bonus openings use the regular entry points and consume a credit once.
  assert jsonb_array_length(public.open_regular_pack())=5;
  assert (public.get_regular_pack_status()->>'bonus')::integer=regular_bonus+9;
  assert (select count(*)=2 from public.regular_pack_openings where opened_by=alice and source='christmas_advent');
  result := public.open_decision_pack();
  assert jsonb_array_length(result)=5 and result=public.open_decision_pack();
  assert (public.get_decision_pack_status()->>'remaining')::integer=decision_remaining+3;
  -- Players who claimed the old day 11 keep the corresponding pack credits.
  insert into public.christmas_advent_claims(user_id, day, granted_kind, packs_remaining)
    values (bob, 11, 'regular', 2);
  update public.user_profiles set bonus_regular_packs=bonus_regular_packs+2 where user_id=bob;
  perform set_config('request.jwt.claim.sub',bob::text,true);
  assert not (public.get_christmas_event()->'gifts'->10 ? 'reward');
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  perform public.christmas_event_action('gift',11,gen_random_uuid());
  assert (select karas_balance=21000 from public.user_profiles where user_id=bob);
  assert (select karas_claimed and packs_remaining=2 and granted_kind='regular'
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
  for milestone_percent in 25..75 by 25 loop
    perform public.christmas_event_action('donate',
      case when milestone_percent = 25 then 52249 else 62499 end, gen_random_uuid());
    begin
      perform public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid());
      raise exception 'Tree milestone unlocked early';
    exception when raise_exception then assert sqlerrm='CHRISTMAS_TREE_LOCKED',sqlerrm; end;
    perform public.christmas_event_action('donate',1,gen_random_uuid());
    assert (public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid())->'treeMilestonesClaimed')
      @> jsonb_build_array(milestone_percent);
    perform public.christmas_event_action('tree_milestone',milestone_percent,gen_random_uuid());
  end loop;
  assert (select bonus_regular_packs=4 from public.user_profiles where user_id=bob);
  assert (select quantity=1 and price_paid=0 from public.card_cosmetic_purchases
    where user_id=bob and cosmetic_id='showcase_frost_ssr');
  assert public.get_christmas_event()->'packs' = '[]'::jsonb;
  assert (public.get_regular_pack_status()->>'bonus')::integer = 4;
  for milestone_percent in 50..75 by 25 loop
    result := public.open_regular_pack();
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
  end loop;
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
  assert exists(select 1 from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.rarete_base='LR' and c.event_only and c.source_id ~ '^(gta-sunset|blackout|christmas)-');
  select karas_balance into before_balance from public.user_profiles where user_id=bob;
  perform public.buy_card_cosmetic('christmas_star',2500,1,gen_random_uuid());
  assert (select karas_balance=before_balance-2500 from public.user_profiles where user_id=bob);
  perform public.set_my_invocation_card_back('christmas_star');
  assert (select cosmetic_id='christmas_star' from public.invocation_card_backs where user_id=bob);

  -- A visitor receives everything before acknowledging the first pop-up.
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  sync_state := public.sync_christmas_tree_rewards();
  assert sync_state->>'delivered'='true';
  assert sync_state->'event'->'treeMilestonesToReveal'='[25,50,75,100]'::jsonb;
  assert (select count(*)=1 from public.christmas_packs where user_id=viewer and kind='tree');
  assert (select count(*)=2 from public.christmas_tree_milestone_claims
    where user_id=viewer and regular_pack_pending);
  assert (public.get_regular_pack_status()->>'bonus')::integer=2;
  assert (select quantity=1 from public.card_cosmetic_purchases where user_id=viewer and cosmetic_id='showcase_frost_ssr');
  sync_state := public.sync_christmas_tree_rewards(25);
  assert sync_state->>'delivered'='false';
  assert sync_state->'event'->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert public.sync_christmas_tree_rewards(25)->'event'->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert public.get_christmas_event()->'treeMilestonesToReveal'='[50,75,100]'::jsonb;
  assert (select count(*)=1 from public.christmas_packs where user_id=viewer and kind='tree');
  assert (select count(*)=2 from public.christmas_tree_milestone_claims
    where user_id=viewer and regular_pack_pending);
  assert (public.get_regular_pack_status()->>'bonus')::integer=2;
  assert (select quantity=1 from public.card_cosmetic_purchases where user_id=viewer and cosmetic_id='showcase_frost_ssr');

  update public.christmas_event set starts_on=(now() at time zone 'Europe/Paris')::date-20,
    ends_on=(now() at time zone 'Europe/Paris')::date where singleton;
  assert public.sync_christmas_tree_rewards(50)->'event'->'treeMilestonesToReveal'='[75,100]'::jsonb;
  perform set_config('request.jwt.claim.sub',late_viewer::text,true);
  assert public.sync_christmas_tree_rewards()->'event'->'treeMilestonesToReveal'='[]'::jsonb;
  assert not exists(select from public.christmas_packs where user_id=late_viewer);
end $test$;
rollback;

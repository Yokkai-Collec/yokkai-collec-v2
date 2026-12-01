begin;
do $test$
declare
  alice uuid := gen_random_uuid();
  bob uuid := gen_random_uuid();
  req uuid := gen_random_uuid();
  gift uuid;
  purchased_pack uuid;
  tree_pack uuid;
  result jsonb;
  before_balance integer;
  regular_bonus integer;
  decision_remaining integer;
  gift_state jsonb;
  gift_day integer;
begin
  insert into auth.users(id,raw_user_meta_data)
  values(alice,'{"pseudo":"NoelTestAvent"}'),(bob,'{"pseudo":"NoelTestSapin"}');
  update public.user_profiles set karas_balance=20000 where user_id in (alice,bob);
  update public.christmas_event set tree_total=0, tree_donated_total=0 where singleton;
  assert (select count(*)=10 and count(*) filter(where rarete_base='LR')=5 and count(*) filter(where rarete_base='SSR')=5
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
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  perform public.christmas_event_action('gift',15,gen_random_uuid());
  select id into strict gift from public.christmas_packs where user_id=alice and kind='advent';
  result:=public.open_christmas_booster(gift);
  assert jsonb_array_length(result)=3 and result=public.open_christmas_booster(gift);
  assert exists(select 1 from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.rarete_base='LR' and c.source_id like 'christmas-%');
  perform public.christmas_event_action('buy',0,req);
  perform public.christmas_event_action('buy',0,req);
  assert (select karas_balance=20250 from public.user_profiles where user_id=alice);
  select id into strict purchased_pack from public.christmas_packs where user_id=alice and kind='christmas';
  result:=public.open_christmas_booster(purchased_pack);
  assert jsonb_array_length(result)=3 and (
    select count(distinct c.id)=3
    from jsonb_array_elements(result) r join public.cards c on c.id=(r->>'id')::uuid
    where c.event_only and c.source_id like 'christmas-%'
  );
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
  assert exists(select from public.regular_pack_openings where opened_by=alice and source='christmas_advent');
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
    perform public.open_christmas_booster(gift);
    raise exception 'Cross-account grant';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_PACK_NOT_FOUND',sqlerrm; end;
  update public.user_profiles set karas_balance=karas_balance+239750 where user_id=bob;
  perform public.christmas_event_action('donate',239749,gen_random_uuid());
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
end $test$;
rollback;

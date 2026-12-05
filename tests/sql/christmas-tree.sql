begin;
do $test$
declare
  gold uuid := gen_random_uuid();
  silver uuid := gen_random_uuid();
  bronze uuid := gen_random_uuid();
  fourth uuid := gen_random_uuid();
  viewer uuid := gen_random_uuid();
  req uuid := gen_random_uuid();
  chat_req uuid := gen_random_uuid();
  today date := public.christmas_day(clock_timestamp());
  board jsonb;
  chat jsonb;
  gif_id uuid;
begin
  -- Isolate the fixture in this rollback-only transaction.
  delete from public.christmas_tree_messages;
  delete from public.christmas_tree_standings;
  delete from public.christmas_tree_contributions;
  update public.christmas_event set starts_on=today-14, ends_on=today+1, tree_goal=10000,
    tree_total=0, tree_donated_total=0, tree_ranked_at=null where singleton;
  insert into auth.users(id,raw_user_meta_data)
  values (gold,'{"pseudo":"TreeTestGold"}'),(silver,'{"pseudo":"TreeTestSilver"}'),
    (bronze,'{"pseudo":"TreeTestBronze"}'),(fourth,'{"pseudo":"TreeTestFourth"}'),
    (viewer,'{"pseudo":"TreeTestViewer"}');
  update public.user_profiles set karas_balance=20000 where user_id in (gold,silver,bronze,fourth,viewer);
  insert into public.pro_access_grants(user_id,reason) values(gold,'Christmas tree profile test');
  insert into public.profile_customizations(user_id,style)
    values(gold,'{"effect":"shimmer","avatarFrame":"orbit","color":"#EFBA35"}');
  insert into public.profile_media_assets(path,user_id,purpose,mime_type,animated,public_url)
    values(gold::text||'/avatar.gif',gold,'avatar','image/gif',true,'https://example.test/christmas-avatar.gif');
  update public.user_profiles set avatar_url='https://example.test/christmas-avatar.gif' where user_id=gold;
  assert not public.finalize_christmas_tree();
  assert not has_table_privilege('authenticated','public.christmas_tree_messages','select');
  assert not has_function_privilege('authenticated','public.finalize_christmas_tree()','execute');

  perform set_config('request.jwt.claim.sub',viewer::text,true);
  assert public.get_christmas_tree()->'ranking'='[]'::jsonb;
  assert public.get_christmas_tree()->'recentDonations'='[]'::jsonb;
  chat := public.get_christmas_tree_chat();
  assert not (chat->>'canWrite')::boolean and not (chat->>'canPost')::boolean;
  assert chat->'messages' = '[]'::jsonb;
  begin
    perform public.send_christmas_tree_message('spectator',gen_random_uuid());
    raise exception 'Spectator wrote to the chat';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_CHAT_DONORS_ONLY',sqlerrm; end;

  perform set_config('request.jwt.claim.sub',gold::text,true);
  perform public.christmas_event_action('donate',4200,req);
  perform public.christmas_event_action('donate',4200,req);
  assert (select karas_balance=15800 from public.user_profiles where user_id=gold);
  chat := public.send_christmas_tree_message(' Bonjour, sapin ! ',chat_req);
  assert chat->'messages'->0->>'message'='Bonjour, sapin !';
  assert (chat->>'canPost')::boolean;
  assert chat->'messages'->0->>'avatarUrl'='https://example.test/christmas-avatar.gif';
  assert chat->'messages'->0->'profileStyle' @> '{"active":true,"style":{"effect":"shimmer"}}'::jsonb;
  assert (chat->'messages'->0->>'mine')::boolean;
  chat := public.send_christmas_tree_message('Bonjour, sapin !',chat_req);
  assert jsonb_array_length(chat->'messages')=1;
  begin
    perform public.send_christmas_tree_message('trop vite',gen_random_uuid());
    raise exception 'Chat rate limiting failed';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_CHAT_RATE_LIMITED',sqlerrm; end;

  perform set_config('request.jwt.claim.sub',silver::text,true);
  perform public.christmas_event_action('donate',3500,gen_random_uuid());
  chat := public.get_christmas_tree_chat();
  assert (chat->>'canWrite')::boolean and not (chat->'messages'->0->>'mine')::boolean;
  perform public.send_christmas_tree_message('Salut !',gen_random_uuid());
  perform set_config('request.jwt.claim.sub',bronze::text,true);
  perform public.christmas_event_action('donate',3500,gen_random_uuid());
  begin
    perform public.send_christmas_tree_message('',gen_random_uuid(),'https://example.test/rejected.gif');
    raise exception 'Accepted a non-Giphy GIF';
  exception when raise_exception then assert sqlerrm='CHAT_GIF_INVALID',sqlerrm; end;
  chat := public.send_christmas_tree_message('', gen_random_uuid(), 'https://media1.giphy.com/media/fixture/giphy.gif');
  gif_id := (chat->>'sentId')::uuid;
  assert exists(select from jsonb_array_elements(chat->'messages') m where m->>'id'=gif_id::text
    and m->>'gifUrl'='https://media1.giphy.com/media/fixture/giphy.gif');
  perform set_config('request.jwt.claim.sub',viewer::text,true);
  chat := public.get_christmas_tree_chat();
  assert not (chat->>'canWrite')::boolean and not (chat->>'canPost')::boolean;
  assert exists(select from jsonb_array_elements(chat->'messages') m where m->>'id'=gif_id::text);
  assert public.report_user(bronze,'spam','christmas_chat',gif_id) is not null;
  perform set_config('request.jwt.claim.sub',silver::text,true);
  assert public.report_user(bronze,'spam','christmas_chat',gif_id) is not null;
  update public.christmas_tree_contributions set created_at=now()-interval '2 minutes' where user_id=silver;
  update public.christmas_tree_contributions set created_at=now()-interval '1 minute' where user_id=bronze;

  perform set_config('request.jwt.claim.sub',fourth::text,true);
  perform public.christmas_event_action('donate',1200,gen_random_uuid());
  update public.christmas_tree_contributions set created_at=now()+interval '1 second' where user_id=fourth;
  board := public.get_christmas_tree();
  assert jsonb_array_length(board->'recentDonations')=4;
  assert board->'recentDonations'->0->>'pseudo'='TreeTestFourth';
  assert board->'recentDonations'->0->>'amount'='1200';
  assert board->'recentDonations'->3->>'pseudo'='TreeTestSilver';
  assert exists(select from jsonb_array_elements(board->'recentDonations') d where d->>'pseudo'='TreeTestGold'
    and d->>'avatarUrl'='https://example.test/christmas-avatar.gif'
    and (d->'cosmetics'->>'active')::boolean);
  assert board->>'totalDonated'='12400' and board->>'contributorCount'='4';
  assert board->>'myPlace'='4' and board->'ranking'->1->>'pseudo'='TreeTestSilver';
  assert board->'ranking'->0->>'avatarUrl'='https://example.test/christmas-avatar.gif';
  assert board->'ranking'->0->'cosmetics' @> '{"active":true,"style":{"effect":"shimmer","avatarFrame":"orbit"}}'::jsonb;
  assert board->'ranking'->1->'cosmetics' @> '{"active":false,"style":{}}'::jsonb;
  assert (select tree_total=10000 and tree_donated_total=12400 from public.christmas_event where singleton);
  assert not exists(select from public.player_title_unlocks where user_id in (gold,silver,bronze,fourth) and title_id like 'christmas_tree_%');

  update public.christmas_event set starts_on=today-15, ends_on=today where singleton;
  assert public.finalize_christmas_tree();
  assert not public.finalize_christmas_tree();
  board := public.get_christmas_tree();
  assert (board->>'finalized')::boolean and board->'ranking'->2->>'pseudo'='TreeTestBronze';
  assert board->'ranking'->0->>'avatarUrl'='https://example.test/christmas-avatar.gif';
  assert (select count(*)=3 from public.player_title_unlocks where user_id in (gold,silver,bronze,fourth) and title_id like 'christmas_tree_%');
  assert exists(select from public.player_title_unlocks where user_id=gold and title_id='christmas_tree_gold');
  assert exists(select from public.player_title_unlocks where user_id=silver and title_id='christmas_tree_silver');
  assert exists(select from public.player_title_unlocks where user_id=bronze and title_id='christmas_tree_bronze');
  assert not (public.get_christmas_tree_chat()->>'canWrite')::boolean;
  begin
    perform public.send_christmas_tree_message('Après clôture',gen_random_uuid());
    raise exception 'Closed chat accepted a post';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_CLOSED',sqlerrm; end;
  begin
    perform public.christmas_event_action('donate',200,gen_random_uuid());
    raise exception 'Closed tree accepted a donation';
  exception when raise_exception then assert sqlerrm='CHRISTMAS_CLOSED',sqlerrm; end;
  assert exists(select 1 from cron.job where jobname='finalize-christmas-tree' and active);
end $test$;
rollback;

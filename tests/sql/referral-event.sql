begin;
update public.event_runtime_config set enabled=true where singleton;
alter table auth.users add column if not exists created_at timestamptz default now();
alter table auth.users add column if not exists banned_until timestamptz;
alter table auth.users add column if not exists deleted_at timestamptz;

do $$
declare bonus_pack uuid; referral_pack uuid; keep_choice uuid; other_choice uuid;
 parent uuid:=gen_random_uuid(); child uuid; code text; event_id uuid; n integer;
 initial_balance integer; result jsonb; stamp timestamptz:=now();
begin
 -- A disposable edition with relative dates keeps the test runnable in future.
 delete from public.referral_event_tiers;
 delete from public.referral_events;
 insert into public.referral_events(slug,starts_at,ends_at) values('test',stamp-interval '4 days',stamp+interval '1 day') returning id into event_id;
 insert into public.referral_event_tiers(event_id,threshold,karas,lr_cards,recruiter_badge) values(event_id,3,750,0,false),(event_id,5,1600,0,false),(event_id,10,4000,0,false),(event_id,15,8000,0,false),(event_id,20,0,5,true);
 insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source) values
 ('event-lr-1','Event LR 1','ANIME/MANGA','LR','https://example.test/lr1.png','test'),
 ('event-lr-2','Event LR 2','ANIME/MANGA','LR','https://example.test/lr2.png','test');
 insert into auth.users(id,raw_user_meta_data,email_confirmed_at,created_at)
 values(parent,jsonb_build_object('pseudo','EventParent'),stamp,stamp-interval '10 days');
 perform set_config('request.jwt.claim.sub',parent::text,true);
 code:=public.create_referral_code();
 insert into public.decision_packs(user_id) values(parent); -- Existing pending daily pack stays intact.
 select karas_balance into initial_balance from public.user_profiles where user_id=parent;
 for n in 1..24 loop
  child:=gen_random_uuid();
  insert into auth.users(id,raw_user_meta_data,created_at)
   values(child,jsonb_build_object('pseudo','EventChild'||n,'referral_code',code),stamp-interval '3 days');
  update auth.users set email_confirmed_at=stamp-interval '2 days' where id=child;
  update public.referrals set created_at=stamp-interval '3 days',verified_at=stamp-interval '2 days',rewarded_at=stamp-interval '2 days' where referred_id=child;
  if n=21 then
   update public.referrals set created_at=stamp-interval '6 days' where referred_id=child;
  elsif n=22 then
   update auth.users set banned_until='infinity' where id=child;
  elsif n=23 then
   update auth.users set deleted_at=stamp where id=child;
  end if;
  if n<>24 then
   insert into public.regular_pack_openings(opened_by,source,opened_at)
   values(child,'timed',stamp-interval '1 day');
  end if;
 end loop;
 if (select bonus_regular_packs from public.user_profiles where user_id=parent)<>120 then
  raise exception 'Existing reward must still grant five packs for each of 24 verified referrals'; end if;
 if exists(select 1 from public.referrals r join public.user_profiles p on p.user_id=r.referred_id where r.referrer_id=parent and p.bonus_regular_packs<>5) then
  raise exception 'Existing referred-player reward changed'; end if;
 result:=public.get_referral_event();
 if (result->>'validCount')::int<>20 then raise exception 'Invalid, banned, anonymized or outside-event referrals counted: %',result; end if;
 if result->'pending'<>jsonb_build_array('EventChild24') then raise exception 'Pending DTO must contain only pseudos: %',result; end if;
 if exists(select 1 from public.referral_event_rewards) then raise exception 'Reading progress awarded money'; end if;
 -- An automatically awarded pack must not masquerade as player activity.
 insert into public.decision_packs(user_id,status,claimed_at,is_compensation) values(child,'claimed',stamp,true) returning id into bonus_pack;
 insert into public.referral_event_rewards(user_id,event_id,threshold,karas,lr_cards,recruiter_badge,decision_pack_id)
 values(child,event_id,20,0,5,true,bonus_pack);
 if (public.get_referral_event()->>'validCount')::int<>20 then raise exception 'Automatic reward counted as active play'; end if;
 update public.event_runtime_config set enabled=false where singleton;
 perform public.settle_referral_events();
 if exists(select 1 from public.referral_event_rewards where user_id=parent) then raise exception 'Disabled event awarded rewards'; end if;
 if public.get_referral_event() is not null then raise exception 'Disabled event exposed'; end if;
 update public.event_runtime_config set enabled=true where singleton;
 perform public.settle_referral_events();
 perform public.settle_referral_events();
 if (select count(*) from public.referral_event_rewards where user_id=parent)<>5 then raise exception 'Duplicate or missing tier'; end if;
 if (select karas_balance from public.user_profiles where user_id=parent)<>initial_balance+14350 then raise exception 'Tier balances must be cumulative and idempotent'; end if;
 if (select count(*) from public.notifications where user_id=parent and type='referral_event_tier')<>5 then raise exception 'Notification duplicated'; end if;
 if not exists(select 1 from public.referral_event_rewards where user_id=parent and threshold=15 and karas=8000) then raise exception '15-referral tier missing'; end if;
 if exists(select 1 from public.user_cards where user_id=parent and rarity='LR') then raise exception 'Granted LR before a choice'; end if;
 select id into strict referral_pack from public.decision_packs where user_id=parent and is_compensation and status='referral_pending';
 if (select count(*) from public.decision_packs where user_id=parent and not is_compensation and status='pending')<>1 then raise exception 'Special pack consumed or replaced the daily pack'; end if;
 if (select count(*) from public.decision_pack_choices c join public.referral_event_rewards r on r.decision_pack_id=c.pack_id where r.user_id=parent and c.rarity='LR' and not c.is_discarded)<>5 then raise exception 'Special pack discarded a reward'; end if;
 result:=public.get_referral_event();
 assert result->'rewardCards'='[]'::jsonb and jsonb_array_length(result->'rewardChoices')=5, 'Pending choices must not appear as owned cards';
 keep_choice:=(result->'rewardChoices'->0->>'instanceId')::uuid;
 other_choice:=(result->'rewardChoices'->1->>'instanceId')::uuid;
 perform set_config('request.jwt.claim.sub',child::text,true);
 begin
  perform public.keep_decision_pack_card(keep_choice);
  raise exception 'Accepted a choice from another player';
 exception when raise_exception then
  if sqlerrm<>'DECISION_CHOICE_UNAVAILABLE' then raise; end if;
 end;
 perform set_config('request.jwt.claim.sub',parent::text,true);
 if not exists(select 1 from jsonb_array_elements(public.list_notifications(30))notice where (notice->>'referralPackCards')::int=5) then raise exception 'Pack notification missing'; end if;
 if (select count(*) from public.player_title_unlocks where user_id=parent and title_id='recruiter')<>1 then raise exception 'Recruiter title missing or duplicated'; end if;
 perform public.equip_player_title('recruiter');
 if public.get_profile(null)->>'titleId'<>'recruiter' then raise exception 'Recruiter title cannot be equipped'; end if;
 -- Other notification types can precede rewards, including with identical timestamps.
 update public.notifications set created_at=stamp+interval '1 minute' where user_id=parent and type<>'referral_event_tier';
 if (select count(*) from jsonb_array_elements(public.list_notifications(30)) notice
     join public.referral_event_rewards reward on reward.id=(notice->>'referenceId')::uuid
     where notice->>'type'='referral_event_tier' and reward.user_id=parent
       and (notice->>'referralReward')::int=reward.karas
       and (notice->>'referralPackCards')::int=reward.lr_cards)<>5 then
  raise exception 'Notification reward projection missing'; end if;
 if has_function_privilege('authenticated','public.settle_referral_events()','execute')
 or has_function_privilege('service_role','public.settle_referral_events()','execute') then raise exception 'Worker exposed to clients'; end if;
 if has_table_privilege('authenticated','public.referral_event_rewards','insert') then raise exception 'Client can forge tiers'; end if;

 -- Ranking reuses exactly the event qualification, not all-time referrals.
 update public.user_profiles set is_public=true where user_id=parent;
 result:=public.get_referral_event()->'leaderboard';
 assert result->'mine'->>'position'='1', 'Event rank missing';
 assert jsonb_array_length(result->'entries')=1, 'Invalid referrals counted in ranking';
 assert result->'entries'->0->>'validCount'='20', 'Ranking differs from event progress';
 assert result->'entries'->0->>'mine'='true', 'Own ranking row not identified';
 update public.user_profiles set is_public=false where user_id=parent;
 result:=public.get_referral_event()->'leaderboard';
 assert result->'entries'='[]'::jsonb and result->'mine'->'position'='null'::jsonb, 'Private profile exposed';
 assert result->'mine'->>'validCount'='20', 'Private player lost own progress';
 update public.user_profiles set is_public=true where user_id=parent;

 insert into public.user_blocks(blocker_id,blocked_id) values(child,parent);
 perform set_config('request.jwt.claim.sub',child::text,true);
 assert public.get_referral_event()->'leaderboard'->'entries'='[]'::jsonb, 'Blocked player exposed in ranking';
 perform set_config('request.jwt.claim.sub',parent::text,true);
 delete from public.user_blocks where blocker_id=child and blocked_id=parent;
 assert not has_function_privilege('authenticated','public.referral_event_leaderboard(uuid)','execute'), 'Ranking helper exposed';

 -- A final-day signup may qualify during grace; an earlier signup may not.
 update public.referral_events set starts_at=stamp-interval '6 days',ends_at=stamp-interval '12 hours' where id=event_id;
 update public.referrals set created_at=stamp-interval '30 hours',rewarded_at=stamp-interval '1 hour',verified_at=stamp-interval '1 hour' where referrer_id=parent;
 update auth.users set created_at=stamp-interval '30 hours' where id in(select referred_id from public.referrals where referrer_id=parent);
 update public.regular_pack_openings set opened_at=stamp-interval '1 hour' where opened_by in(select referred_id from public.referrals where referrer_id=parent);
 if (select count(*) from public.referral_event_qualified(event_id))<>21 then raise exception 'Final-day grace not honored'; end if;
 update auth.users set created_at=stamp-interval '3 days' where id in(select referred_id from public.referrals where referrer_id=parent);
 if exists(select 1 from public.referral_event_qualified(event_id)) then raise exception 'Grace incorrectly extends early signups'; end if;
 update public.referral_events set ends_at=stamp-interval '25 hours' where id=event_id;
 if exists(select 1 from public.referral_event_qualified(event_id)) then raise exception 'Late qualification counted'; end if;

 -- Monthly reset: the worker opens the next one-month edition with the same milestones.
 perform public.settle_referral_events();
 perform public.settle_referral_events();
 if (select count(*) from public.referral_events)<>2 or not exists(
  select 1 from public.referral_events n join public.referral_events o on o.id=event_id
  where n.starts_at=o.ends_at and n.ends_at=((o.ends_at at time zone 'UTC')+interval '1 month') at time zone 'UTC'
  and (select count(*) from public.referral_event_tiers t where t.event_id=n.id)=5)
 then raise exception 'Monthly referral event not renewed'; end if;

 result:=public.get_referral_event();
 assert (result->>'id')::uuid<>event_id and result->'rewardChoices'->0->>'instanceId'=keep_choice::text,
  'An unclaimed reward must survive the edition change';
 result:=public.keep_decision_pack_card(keep_choice);
 assert (result->>'karasReward')::int=0, 'Unchosen LR must not generate extra Karas';
 assert (select count(*) from public.user_cards where user_id=parent and rarity='LR' and not is_evolved and is_first_owner)=1,
  'Exactly one owned LR must result from the choice';
 assert (select count(*) from public.decision_pack_choices where pack_id=referral_pack and is_discarded)=4,
  'The other four choices must be closed';
 assert (select cards from public.referral_event_rewards where decision_pack_id=referral_pack)=jsonb_build_array(result),
  'Receipt must record the chosen collection instance';
 assert (select count(*) from public.decision_packs where user_id=parent and not is_compensation and status='pending')=1,
  'Claim consumed the daily Decision Pack';
 foreach keep_choice in array array[keep_choice,other_choice] loop
  begin
   perform public.keep_decision_pack_card(keep_choice);
   raise exception 'Awarded a second LR from the referral pack';
  exception when raise_exception then
   if sqlerrm<>'DECISION_CHOICE_UNAVAILABLE' then raise; end if;
  end;
 end loop;
end;$$;
rollback;

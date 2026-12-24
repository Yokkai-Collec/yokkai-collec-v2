import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("shared-network pack synchrony alerts Discord only for repeated independent actions", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async sql => (await db.query(sql)).rows;
  assert.deepEqual(
    await rows(
      "select schedule,command from cron.job where active and jobname='anticheat-pack-sync'"
    ),
    [
      {
        schedule: "8,23,38,53 * * * *",
        command: "select public.run_anticheat_pack_sync();"
      }
    ]
  );
  const candidates = () =>
    rows("select * from public.anticheat_pack_sync_candidates()");
  const run = () => db.exec("select public.run_anticheat_pack_sync()");
  const alerts = () =>
    rows(`select e.metadata,d.payload,public.anticheat_discord_event_allowed(e.id) allowed,
    (select count(*)::int from public.anticheat_event_subjects s where s.event_id=e.id) subjects
    from public.anticheat_events e join public.anticheat_discord_outbox d on d.event_id=e.id
    where e.metadata->>'category'='PACK_SYNC_REVIEW'`);
  const snapshot = () =>
    rows(`select u.id,to_jsonb(u) account,to_jsonb(p) profile,to_jsonb(c) risk
    from auth.users u join public.user_profiles p on p.user_id=u.id
    left join public.anticheat_cases c on c.user_id=u.id order by u.id`);
  await db.exec(`
    create temp table players as select i,gen_random_uuid() id from generate_series(1,3) i;
    insert into auth.users(id,raw_user_meta_data)
      select id,jsonb_build_object('pseudo','SyncTest'||i) from players;
    insert into public.anticheat_network_observations(network_identity,user_id,first_seen_at,last_seen_at)
      select 'v1:'||repeat(k,64),id,now()-interval '6 hours',now()-interval '1 minute'
        from players cross join unnest(array['a','b']) k where i<3;
    insert into public.anticheat_network_observations(network_identity,user_id,first_seen_at,last_seen_at)
      select 'v1:'||repeat('a',64),id,now()-interval '25 hours',now()-interval '25 hours' from players where i=3;
    update public.anticheat_runtime_flags set enabled=false where flag='discord_alerts_v2';
    insert into public.anticheat_discord_config(webhook_url) values('https://discord.com/api/webhooks/123456/dummy');
    begin;
  `);
  const add = (tx, age, ms, count = 5) =>
    db.exec(`
    insert into public.regular_pack_openings(opened_by,source,progress_transaction,opened_at)
      select id,'timed',i*1000+${tx},now()-interval '${age} minutes'+j*interval '100 milliseconds'
        +case when i=2 then interval '${ms} milliseconds' else interval '0' end
      from players cross join generate_series(0,${count - 1}) j`);
  // Replay the relative server times of four observed pairs, with synthetic network evidence.
  await add(1, 285.183, 93.2);
  assert.deepEqual(
    await candidates(),
    [],
    "two shared networks and five rows still make one match"
  );
  await add(2, 232.18, 90);
  await add(3, 124.781, -53.5);
  assert.deepEqual(await candidates(), [], "no recent activity");
  await db.exec("savepoint variants");
  await add(4, 6, 1001);
  assert.deepEqual(
    await candidates(),
    [],
    "a second plus one millisecond is outside the window"
  );
  await db.exec("rollback to variants");
  await add(4, 6, 60.8);
  const hits = await candidates();
  assert.equal(
    hits.length,
    1,
    "ignore stale network evidence for third player"
  );
  assert.equal(Number(hits[0].regular_and_decision), 4);
  assert.equal(Number(hits[0].closest_ms), 53.5);
  await db.exec(
    "savepoint network; delete from public.anticheat_network_observations where user_id=(select id from players where i=2)"
  );
  assert.deepEqual(
    await candidates(),
    [],
    "same times without a shared network"
  );
  await db.exec("rollback to network");
  await db.exec(`insert into public.anticheat_account_exemptions(user_id,reason)
    select id,'Known household' from players where i=1`);
  assert.deepEqual(await candidates(), []);
  await db.exec(`rollback to variants;
    delete from public.regular_pack_openings;
    insert into public.decision_packs(user_id,created_at)
      select id,now()-interval '2 minutes'+i*interval '1 second' from players;`);
  await add(5, 45, 20, 10);
  await add(6, 44, 20, 1);
  assert.deepEqual(
    await candidates(),
    [],
    "two quick batches cannot make a third independent episode"
  );
  await add(7, 22, 10, 1);
  assert.equal(Number((await candidates())[0].decision_count), 1);
  await db.exec("update public.decision_packs set is_compensation=true");
  assert.deepEqual(await candidates(), [], "compensation excluded");
  await db.exec("rollback to variants");
  await add(4, 6, 60.8);
  await db.exec(`insert into public.regular_pack_openings(opened_by,source,progress_transaction,opened_at)
    select id,'timed',2008,now()-interval '6 minutes'+interval '500 milliseconds' from players where i=2`);
  assert.equal(
    Number((await candidates())[0].regular_and_decision),
    4,
    "one match per opening"
  );
  const before = await snapshot();
  const priorities = () =>
    rows(`select i,score from public.pack_review_priorities
    join players on player=id order by i`);
  const pair = [
    { i: 1, score: 70 },
    { i: 2, score: 70 }
  ];
  await run();
  assert.deepEqual(await alerts(), [], "Discord disabled");
  assert.deepEqual(
    await priorities(),
    pair,
    "both participants are detected even with Discord disabled"
  );
  assert.deepEqual(
    await rows(`select role from unnest(array['anon','authenticated','service_role']) role
    where has_table_privilege(role,'public.pack_review_priorities','SELECT,INSERT,UPDATE,DELETE')`),
    []
  );
  await db.exec(
    "update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2'"
  );
  await db.exec(`delete from public.pack_review_priorities;
    savepoint unconfigured; delete from public.anticheat_discord_config;`);
  await run();
  assert.deepEqual(await alerts(), []);
  assert.deepEqual(
    await priorities(),
    pair,
    "a missing webhook cannot disable detection"
  );
  await db.exec(`rollback to unconfigured;
    alter table public.anticheat_discord_outbox add constraint simulated_outage check(false) not valid;`);
  await run();
  assert.deepEqual(
    await priorities(),
    pair,
    "outbox failure does not roll back detection"
  );
  assert.deepEqual(
    await rows(
      "select 1 from public.anticheat_events where metadata->>'category'='PACK_SYNC_REVIEW'"
    ),
    [],
    "failed notification does not consume the daily slot"
  );
  await db.exec(
    "alter table public.anticheat_discord_outbox drop constraint simulated_outage"
  );
  await run();
  await run();
  const result = await alerts();
  assert.equal(result.length, 1);
  const [{ metadata, payload, allowed, subjects }] = result;
  assert.equal(allowed, true);
  assert.equal(subjects, 0);
  assert.deepEqual(await snapshot(), before);
  assert.equal(metadata.matches, 4);
  assert.deepEqual(payload.allowed_mentions.parse, []);
  assert.match(payload.embeds[0].title, /packs synchronisées/);
  assert.match(payload.embeds[0].description, /Aucune sanction automatique/);
  assert.match(JSON.stringify(payload), /SyncTest1/);
  assert.match(JSON.stringify(payload), /SyncTest2/);
  assert.doesNotMatch(JSON.stringify(result), /v1:|SyncTest3/);
  assert.deepEqual(
    await rows(`select role,fn from unnest(array['anon','authenticated','service_role']) role
    cross join unnest(array['public.run_anticheat_pack_sync()','public.anticheat_pack_sync_candidates()']) fn
    where has_function_privilege(role,fn,'EXECUTE')`),
    []
  );
  await db.exec("rollback");
});

test("automation review combines independent signals without scoring or sanctioning players", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async sql => (await db.query(sql)).rows;
  await db.exec(`
    create temp table players as select i, gen_random_uuid() id from generate_series(1,9) i;
    insert into auth.users(id,raw_user_meta_data)
      select id,jsonb_build_object('pseudo','AutomationTest'||i) from players;
    update public.user_profiles set next_regular_pack_at=now();
    update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2';
    insert into public.anticheat_discord_config(webhook_url) values('https://discord.com/api/webhooks/123456/dummy');
    insert into public.anticheat_account_exemptions(user_id,reason)
      select id,'Known household' from players where i=7;
  `);
  await db.exec(`
    begin;
    -- One regular cadence, two fast reactions to availability (x5 and x10),
    -- a long irregular session, two synchronized accounts, an exemption,
    -- a human-like pattern and bonus packs.
    with patterns(i,qty,last_j,minutes,offset_s) as (values
      (1,1,10,6,0),(2,5,9,26,0),(3,10,9,51,0),(4,1,21,59,0),
      (5,5,5,28,0),(6,5,5,28,0.250),(7,1,10,8,0),(8,1,20,37,0),(9,1,15,12,0)
    ), lots as (
      select p.id,p.i,x.qty,j,now()-interval '2 minutes'-j*x.minutes*interval '1 minute'
        -case when p.i in(2,3,4,8) then (j%3)*interval '5 seconds' else interval '0' end
        +offset_s*interval '1 second' + (case when p.i=6 then 5 else p.i end)*interval '2 seconds' started
      from players p join patterns x using(i) cross join lateral generate_series(0,last_j) j
    )
    insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at,timed_ready_at)
      select id,1000*i+j,case when i=9 then 'legacy_bonus' else 'timed' end,
        started+k*interval '100 ms',
        case when i in(2,3,8) then started-(qty-1-k)*interval '5 minutes'
          -case when i=8 or j=5 then interval '12 seconds' else interval '0.5 seconds' end end
      from lots cross join lateral generate_series(0,qty-1) k;
  `);
  const signals = () =>
    rows(`select p.i,a.details from public.anticheat_pack_automation_candidates() a
      join players p on p.id=a.player_a where player_b is null order by p.i`);
  const sync = () =>
    rows(
      `select details from public.anticheat_pack_automation_candidates() where player_b is not null`
    );
  const alerts = () =>
    rows(`select e.metadata,d.payload, public.anticheat_discord_event_allowed(e.id) allowed
    from public.anticheat_events e join public.anticheat_discord_outbox d on d.event_id=e.id
    where e.metadata->>'category' in('PACK_AUTOMATION_REVIEW','PACK_SYNC_REVIEW')`);
  const before = await rows(
    "select * from public.anticheat_cases order by user_id"
  );
  const actual = await signals();
  assert.deepEqual(
    actual.map(x => x.i),
    [1, 2, 3, 4]
  );
  assert.equal(actual[0].details.spreadSeconds, 0);
  assert.equal(
    actual[0].details.fastCount,
    undefined,
    "no invented reaction times for historical rows"
  );
  assert.equal(actual[1].details.fastCount, 9);
  assert.equal(actual[2].details.fastCount, 9);
  assert.ok(actual[3].details.continuousHours >= 20);
  assert.deepEqual(
    (await sync()).map(x => [x.details.matches, x.details.sharedNetwork]),
    [[6, false]]
  );
  await db.exec("savepoint controls");
  await db.exec(`update public.regular_pack_openings set opened_at=opened_at+interval '1 ms'
      where progress_transaction=6001;
    update public.regular_pack_openings set timed_ready_at=timed_ready_at-interval '2 seconds'
      where progress_transaction in (2002,3002);
    delete from public.regular_pack_openings where progress_transaction in (1001,4010);`);
  assert.deepEqual(
    await sync(),
    [],
    "five synchronized lots are insufficient without a common network"
  );
  assert.deepEqual(
    await signals(),
    [],
    "breaks, shorter runs and eight quick openings are insufficient"
  );
  await db.exec(`rollback to controls;
    insert into public.anticheat_network_observations(network_identity,user_id,first_seen_at,last_seen_at)
      select 'v1:'||repeat('c',64),id,now()-interval '4 hours',now()-interval '1 minute' from players where i in(5,6);`);
  assert.deepEqual(
    await sync(),
    [],
    "a shared network uses the existing detector only"
  );
  await db.exec(
    `rollback to controls; select public.run_anticheat_pack_sync(); select public.run_anticheat_pack_sync();`
  );
  const sent = await alerts();
  assert.equal(sent.length, 5);
  const priorities = () =>
    rows(`select score,observed_at from public.pack_review_priorities
    join players on player=id where i=1 order by score`);
  const first = await priorities();
  assert.deepEqual(
    first.map(p => p.score),
    [70]
  );
  // The same category gains a second signal within the Discord quiet period.
  await db.exec(`update public.regular_pack_openings set timed_ready_at=opened_at-interval '500 milliseconds'
    where opened_by=(select id from players where i=1);
    select public.run_anticheat_pack_sync(); select public.run_anticheat_pack_sync();`);
  assert.deepEqual(
    (await priorities()).map(p => p.score),
    [70, 85]
  );
  assert.equal(
    (await alerts()).length,
    5,
    "priority rises without another message"
  );
  await db.exec(`update public.pack_review_priorities set observed_at=now()-interval '25 hours' where score=85;
    update public.regular_pack_openings set timed_ready_at=null where opened_by=(select id from players where i=1);
    select public.run_anticheat_pack_sync();`);
  assert.deepEqual(
    await priorities(),
    first,
    "expired peak removed, old evidence not renewed by polling"
  );
  for (const { metadata, payload, allowed } of sent) {
    assert.equal(allowed, true);
    assert.ok(metadata.reviewScore >= 60 && metadata.reviewScore <= 100);
    assert.deepEqual(payload.allowed_mentions.parse, []);
    assert.match(JSON.stringify(payload), /Priorité de revue/);
    if (metadata.sharedNetwork === false)
      assert.match(JSON.stringify(payload), /Aucun réseau commun/);
  }
  assert.deepEqual(
    await rows("select * from public.anticheat_cases order by user_id"),
    before
  );
  assert.deepEqual(
    await rows(`select s.event_id from public.anticheat_event_subjects s
    join public.anticheat_events e on e.id=s.event_id where e.metadata->>'category' like 'PACK_%'`),
    []
  );
  assert.deepEqual(
    await rows(`select role from unnest(array['anon','authenticated','service_role']) role
    where has_function_privilege(role,'public.anticheat_pack_automation_candidates()','EXECUTE')`),
    []
  );
  await db.exec("rollback");
  // Exercise the real RPC in a clean transaction. A full, idle reserve
  // must preserve the old deadline even when later draws clamp the timer.
  await db.exec(`
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    select 'sync-'||r,r,'ANIME/MANGA','Timer',r::public.card_rarity,'https://example.test/card.png','test'
      from unnest(array['C','R','SR','SSR','LR']) r;
    update public.user_profiles set next_regular_pack_at=now()-interval '2 hours',bonus_regular_packs=0;
    select set_config('request.jwt.claim.sub',(select id::text from players where i=1),false);
    set role authenticated;
    select public.open_regular_packs(5);
    reset role;
  `);
  assert.deepEqual(
    await rows(`select count(timed_ready_at)::integer n,
    min(timed_ready_at)<min(opened_at)-interval '110 minutes' idle
    from public.regular_pack_openings where opened_by=(select id from players where i=1)`),
    [{ n: 5, idle: true }]
  );
  await db.exec(`update public.user_profiles set bonus_regular_packs=1 where user_id=(select id from players where i=1);
    set role authenticated; select public.open_regular_pack(); reset role;`);
  assert.deepEqual(
    await rows(`select timed_ready_at from public.regular_pack_openings
    where opened_by=(select id from players where i=1) and source<>'timed'`),
    [{ timed_ready_at: null }]
  );
});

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
  await run();
  assert.deepEqual(await alerts(), [], "Discord disabled");
  await db.exec(
    "update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2'"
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

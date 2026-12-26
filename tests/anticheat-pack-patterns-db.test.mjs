import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

async function setup(t) {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async sql => (await db.query(sql)).rows;
  await db.exec(`
    begin;
    create temp table players as select i, gen_random_uuid() id from generate_series(1,2) i;
    insert into auth.users(id,raw_user_meta_data)
      select id,jsonb_build_object('pseudo','PatternTest'||i) from players;
    update public.user_profiles set next_regular_pack_at=now();
    update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2';
    insert into public.anticheat_discord_config(webhook_url) values('https://discord.com/api/webhooks/123456/dummy');
  `);
  const patterns = () =>
    rows("select details from public.anticheat_pack_pattern_candidates()");
  const run = () => db.exec("select public.run_anticheat_pack_sync()");
  const alerts = () =>
    rows(`select e.metadata,d.payload,
      public.anticheat_discord_event_allowed(e.id) allowed,
      exists(select from public.anticheat_event_subjects s where s.event_id=e.id) associated
    from public.anticheat_events e join public.anticheat_discord_outbox d on d.event_id=e.id
    where e.metadata->>'category' in ('PACK_AUTOMATION_REVIEW','PACK_SYNC_REVIEW')`);
  const priorities = () =>
    rows(
      `select i,public.pack_review_priority(id) priority from players order by i`
    );
  const variant = async (sql, reason) => {
    await db.exec("savepoint variant;" + sql);
    assert.deepEqual(await patterns(), [], reason);
    await db.exec("rollback to variant");
  };
  return { db, rows, patterns, run, alerts, priorities, variant };
}

test("short cadences require independent series on distinct days and fresh evidence", async t => {
  const { db, rows, patterns, run, alerts, priorities, variant } =
    await setup(t);
  assert.deepEqual(
    await rows(`select role from unnest(array['anon','authenticated','service_role']) role
    where has_function_privilege(role,'public.anticheat_pack_pattern_candidates()','EXECUTE')`),
    []
  );
  // Two five-lot series, 30 hours apart. No hard-coded expected cadence.
  const series = (base, age) =>
    db.exec(`
    insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at)
    select id,${base}+j,'timed',now()-interval '${age} hours'-interval '5 minutes'
      -j*interval '32 minutes'+(j%3)*interval '175 milliseconds'+k*interval '15 milliseconds'
    from players cross join generate_series(0,4) j cross join generate_series(0,4) k where i=1`);
  await series(100, 0);
  assert.deepEqual(await patterns(), [], "one burst");
  await series(200, 30);
  const [{ details }] = await patterns();
  assert.equal(details.pattern, "repeated_cadence");
  assert.equal(details.quantity, 5);
  assert.equal(details.reviewScore, 70);
  assert.equal(details.minSeconds, 1919.825);
  assert.equal(details.maxSeconds, 1920.35);
  await variant(
    "delete from public.regular_pack_openings where progress_transaction=204",
    "too short"
  );
  await variant(
    `update public.regular_pack_openings set source='legacy_bonus'
    where progress_transaction=202 and opened_at=(select min(opened_at) from public.regular_pack_openings where progress_transaction=202)`,
    "mixed lot"
  );
  await variant(
    `update public.regular_pack_openings set opened_at=opened_at-(progress_transaction-200)*interval '3 seconds'
    where progress_transaction>=200`,
    "regular but different cadences"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at-interval '7 days' where progress_transaction>=200",
    "stale history"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at-interval '1 hour'",
    "no recent evidence"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at+interval '26 hours' where progress_transaction>=200",
    "series too close"
  );
  await variant(
    "insert into public.anticheat_account_exemptions(user_id,reason) select id,'Exempt test account' from players where i=1",
    "exempt"
  );
  await db.exec(
    "savepoint uninterrupted; delete from public.regular_pack_openings"
  );
  await db.exec(`insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at)
    select id,j,'timed',now()-interval '1 minute'-j*interval '30 minutes'
    from players cross join generate_series(0,55) j where i=1`);
  assert.deepEqual(await patterns(), [], "one session spanning midnight");
  await db.exec("rollback to uninterrupted");
  await run();
  await run();
  assert.deepEqual(await priorities(), [
    { i: 1, priority: 70 },
    { i: 2, priority: 0 }
  ]);
  const sent = await alerts();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].allowed, true);
  assert.equal(sent[0].associated, false);
  assert.match(JSON.stringify(sent[0].payload), /Deux séries de 5 lots ×5/);
  assert.deepEqual(sent[0].payload.allowed_mentions.parse, []);
  assert.deepEqual(
    await rows(`select 1 from public.pack_review_priorities
    where observed_at<>(select min(opened_at) from public.regular_pack_openings where progress_transaction=100)`),
    []
  );
  await db.exec("rollback");
});

test("offset pairs need independent, sustained coincidences and never double-notify", async t => {
  const { db, rows, patterns, run, alerts, priorities, variant } =
    await setup(t);
  // Ten one-to-one matches. Five within 30 s, the rest up to the exact 60 s boundary.
  await db.exec(`
    with pairs(j,age,offset_s) as (values
      (0,5,60),(1,34,-8),(2,67,30),(3,99,-38),(4,127,45),
      (5,160,-20),(6,191,35),(7,227,-55),(8,255,1),(9,285,-18)
    )
    insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at)
      select id,i*1000+j,'timed',now()-age*interval '1 minute'+k*interval '10 milliseconds'
        +case when i=2 then offset_s*interval '1 second' else interval '0' end
      from players cross join pairs cross join generate_series(0,4) k`);
  const [{ details }] = await patterns();
  assert.equal(details.pattern, "offset_pair");
  assert.equal(details.matches, 10);
  assert.equal(details.closeMatches, 5);
  assert.equal(details.closestMs, 1000);
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at+interval '1 ms' where progress_transaction=2000",
    "past 60s"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at+interval '1 ms' where progress_transaction=2002",
    "too few close hits"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at-interval '1 hour'",
    "stale pair"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at+interval '28 minutes' where progress_transaction in(1001,2001)",
    "burst"
  );
  await variant(
    "update public.regular_pack_openings set opened_at=opened_at+interval '50 minutes' where progress_transaction in(1009,2009,1008,2008)",
    "span below four hours"
  );
  await variant(
    "delete from public.regular_pack_openings where progress_transaction=2001 and opened_at>(select min(opened_at) from public.regular_pack_openings where progress_transaction=2001)",
    "different lot size"
  );
  await variant(
    "insert into public.anticheat_account_exemptions(user_id,reason) select id,'Exempt test account' from players where i=2",
    "one member exempt"
  );
  await variant(
    `insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at)
    select id,3000+j,'timed',now()-interval '9 hours'-j*interval '5 minutes'
    from players cross join generate_series(1,31) j where i=1`,
    "sparse coincidences for a high-volume account"
  );
  await db.exec(`savepoint ordinary;
    insert into public.regular_pack_openings(opened_by,progress_transaction,source,opened_at)
    select opened_by,4001,'timed',opened_at+interval '3 seconds'
      from public.regular_pack_openings where progress_transaction=2001`);
  assert.equal((await patterns())[0].details.matches, 10);
  await db.exec("rollback to ordinary");
  const cases = () =>
    rows("select * from public.anticheat_cases order by user_id");
  const before = await cases();
  await db.exec(
    "update public.anticheat_runtime_flags set enabled=false where flag='discord_alerts_v2'"
  );
  await run();
  assert.deepEqual(await alerts(), []);
  assert.deepEqual(await priorities(), [
    { i: 1, priority: 70 },
    { i: 2, priority: 70 }
  ]);
  await db.exec(
    "update public.anticheat_runtime_flags set enabled=true where flag='discord_alerts_v2'"
  );
  await run();
  await run();
  const sent = await alerts();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].allowed, true);
  assert.equal(sent[0].associated, false);
  assert.match(
    JSON.stringify(sent[0].payload),
    /10 coïncidences à 60 s ou moins, dont 5 à 30 s/
  );
  assert.deepEqual(await cases(), before);
  // When both rules fire together, only one notice is queued; keep the stronger score.
  await db.exec(`rollback to ordinary;
    update public.regular_pack_openings b set opened_at=(
      select min(a.opened_at) from public.regular_pack_openings a
      where a.progress_transaction=b.progress_transaction-1000)+interval '100 ms'
    where b.progress_transaction>=2000`);
  assert.equal((await patterns()).length, 1);
  await run();
  assert.equal((await alerts()).length, 1);
  assert.equal((await alerts())[0].metadata.reviewScore, 85);
  assert.deepEqual(await priorities(), [
    { i: 1, priority: 85 },
    { i: 2, priority: 85 }
  ]);
  await db.exec("rollback");
});

import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("self deletion checks both Storage owners before fencing and again before cleanup", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const id = "56000000-0000-4000-8000-000000000001";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values ($1,'{"pseudo":"LegacyOwner"}')`,
    [id]
  );
  await db.query(
    "insert into storage.objects(bucket_id,name,owner_id,owner) values ('cards','catalog.png','other',$1)",
    [id]
  );
  const start = () =>
    db.query("select public.begin_self_requested_account_deletion($1)", [id]);
  const prepare = () =>
    db.query("select public.prepare_account_deletion($1) files", [id]);
  await assert.rejects(start(), /STORAGE_OWNERSHIP_REQUIRES_REVIEW/);
  assert.equal(
    (await db.query("select user_id from public.account_deletion_log")).rows
      .length,
    0
  );
  await db.exec("delete from storage.objects");
  await start();
  await db.query(
    "insert into storage.objects(bucket_id,name,owner) values ('cards','late.png',$1)",
    [id]
  );
  await assert.rejects(prepare(), /STORAGE_OWNERSHIP_REQUIRES_REVIEW/);
  await db.exec("delete from storage.objects");
  await db.query(
    `insert into storage.objects(bucket_id,name,owner,owner_id) values
    ('avatars','a',null,$1::text),('profile-wall-media','b',$1::text::uuid,null),
    ('avatars','other/file',null,'other')`,
    [id]
  );
  assert.deepEqual((await prepare()).rows[0].files, [
    { bucket: "avatars", name: "a" },
    { bucket: "profile-wall-media", name: "b" }
  ]);
  const sources = await db.query(
    "select prosrc from pg_proc where oid in ('public.begin_account_deletion(uuid)'::regprocedure,'public.prepare_account_deletion_without_billing(uuid)'::regprocedure)"
  );
  for (const { prosrc } of sources.rows)
    assert.doesNotMatch(prosrc, /to_jsonb\(o\)/i);
  // Check that the archive's earliest sale lookup can use an ordered, selective index.
  await db.exec("set enable_seqscan=off");
  const plan = await db.query(
    `explain (costs off) select min(occurred_at) from public.anticheat_events where event_type='auction_sold' and subject_id=$1`,
    [id]
  );
  assert.match(
    plan.rows.map(r => r["QUERY PLAN"]).join("\n"),
    /Index Cond: .*subject_id/
  );
});

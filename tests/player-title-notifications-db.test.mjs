import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("earned titles notify their owner once, independently of the unseen badge", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const owner = "7d000000-0000-4000-8000-000000000091";
  const other = "7d000000-0000-4000-8000-000000000092";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values
    ($1,'{"pseudo":"TitleNoticeOwner"}'),($2,'{"pseudo":"TitleNoticeOther"}')`,
    [owner, other]
  );
  const login = id =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const notices = async () =>
    (
      await db.query("select public.list_notifications() items")
    ).rows[0].items.filter(n => n.type === "player_title_unlocked");
  await login(owner);
  assert.deepEqual(await notices(), []);
  await db.query(
    `insert into public.player_title_unlocks(user_id,title_id,seen_at)
    values ($1,'unlucky',null),($1,'very_unlucky',now())`,
    [owner]
  );
  await db.query(
    "insert into public.player_title_unlocks(user_id,title_id) values ($1,'unlucky') on conflict do nothing",
    [owner]
  );
  const notes = await notices();
  assert.deepEqual(
    notes.map(n => n.titleId),
    ["unlucky"]
  );
  const [note] = notes;
  assert.equal(note.readAt, null);
  const push = (
    await db.query("select public.get_push_notification($1,$2) p", [
      note.id,
      note.createdAt
    ])
  ).rows[0].p;
  assert.equal(push.notification.titleId, "unlucky");
  await db.query("select public.mark_notification_read($1)", [note.id]);
  assert.ok((await notices())[0].readAt);
  const profile = (await db.query("select public.get_profile(null) p")).rows[0]
    .p;
  assert.ok(profile.unseenTitleIds.includes("unlucky"));
  assert.equal(profile.titleId, "collector");
  await login(other);
  assert.deepEqual(await notices(), []);
});

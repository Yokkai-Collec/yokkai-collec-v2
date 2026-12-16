import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("PRO bell notifies each new tier once without replaying the rollout or changing the equipped badge", async t => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261216050000_pro_badge_notifications.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(dir)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  const owner = randomUUID(),
    other = randomUUID(),
    lapsed = randomUUID();
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values
  ($1,'{"pseudo":"ProNoticeOwner"}'),($2,'{"pseudo":"ProNoticeOther"}'),($3,'{"pseudo":"ProNoticeLapsed"}')`,
    [owner, other, lapsed]
  );
  const grant = id =>
    db.query(
      "insert into public.pro_access_grants(user_id,reason) values ($1,'loyalty fixture')",
      [id]
    );
  const lapse = id =>
    db.query("delete from public.pro_access_grants where user_id=$1", [id]);
  const age = (id, months) =>
    db.query(
      `update public.pro_loyalty_periods
    set coverage=tstzmultirange(tstzrange(now()-make_interval(months=>$2)-interval '2 days',upper(coverage)))
    where user_id=$1 and source='grant'`,
      [id, months]
    );
  const asUser = async (id, sql, args = []) => {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id
      ]);
      return (await db.query("select " + sql + " as result", args)).rows[0]
        .result;
    } finally {
      await db.exec("reset role");
    }
  };
  const notices = async id =>
    (await asUser(id, "public.list_notifications(50,true)")).items.filter(
      n => n.type === "pro_badge_unlocked"
    );
  const months = async id =>
    (await notices(id)).map(n => n.proBadgeMonth).sort((a, b) => a - b);
  await grant(owner);
  await age(owner, 3);
  await grant(lapsed);
  await age(lapsed, 8);
  await lapse(lapsed);
  await db.exec(readFileSync(new URL(migration, dir), "utf8"));
  await assert.rejects(
    asUser(owner, "(select count(*) from public.pro_badge_unlocks)"),
    /permission denied/
  );
  await assert.rejects(
    asUser(owner, "public.refresh_notification_achievements($1)", [other]),
    /permission denied/
  );
  assert.deepEqual(await notices(owner), []);
  assert.deepEqual(await notices(other), []);
  await grant(lapsed);
  assert.deepEqual(await notices(lapsed), []);
  await asUser(owner, "public.equip_pro_badge(3)");
  const badge = () => asUser(owner, "public.get_notification_badge()");
  const before = await badge();
  await age(owner, 4);
  assert.equal((await badge()).unread, before.unread + 1);
  assert.deepEqual(await months(owner), [4]);
  const [platinum] = await notices(owner);
  assert.equal(platinum.readAt, null);
  const push = await db.query("select public.get_push_notification($1,$2) p", [
    platinum.id,
    platinum.createdAt
  ]);
  assert.equal(push.rows[0].p.notification.proBadgeMonth, 4);
  assert.equal(
    (
      await db.query("select public.billing_profile_cosmetics($1) info", [
        owner
      ])
    ).rows[0].info.proBadgeMonth,
    3
  );
  await asUser(owner, "public.mark_notification_read($1)", [platinum.id]);
  assert.ok((await notices(owner))[0].readAt);
  await db.query("delete from public.notifications where id=$1", [platinum.id]);
  await lapse(owner);
  await grant(owner);
  assert.deepEqual(await months(owner), []);
  await age(owner, 6);
  assert.deepEqual(await months(owner), [5, 6]);
  await grant(other);
  assert.deepEqual(await months(other), [0]);
  await age(other, 15);
  assert.deepEqual(
    await months(other),
    Array.from({ length: 13 }, (_, i) => i)
  );
  await age(other, 16);
  assert.equal((await notices(other)).length, 13);
  assert.deepEqual(await months(owner), [5, 6]);
});

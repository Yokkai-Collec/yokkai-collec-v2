import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("ban backfill, 48h suspension and permanent ban refund once and preserve unrelated alerts", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261220220000_cancel_banned_market_requests.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  const one = async (sql, params = []) =>
    Object.values((await db.query(sql, params)).rows[0])[0];
  const [buyer, other, seller] = [randomUUID(), randomUUID(), randomUUID()];
  await db.exec(
    "alter table auth.users add column banned_until timestamptz,add column updated_at timestamptz;create table auth.sessions(user_id uuid)"
  );
  for (const [index, id] of [buyer, other, seller].entries()) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo: "BuyerTest" + index })]
    );
    await db.query(
      "update public.user_profiles set karas_balance=1000 where user_id=$1",
      [id]
    );
  }
  const offer = async (user, name, price) => {
    const card = await one(
      "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) values('test',$1,$1,'ANIME/MANGA','SSR','https://example.test/card.png') returning id",
      [name]
    );
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'SSR')",
      [seller, card]
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      user
    ]);
    return one("select public.create_market_request($1,$2,$3,false)", [
      card,
      price,
      randomUUID()
    ]);
  };
  const balance = () =>
    one("select karas_balance from public.user_profiles where user_id=$1", [
      buyer
    ]);
  const status = id =>
    one("select status from public.market_requests where id=$1", [id]);
  const suspend = () =>
    db.query(
      "update auth.users set banned_until=now()+interval '48 hours' where id=$1",
      [buyer]
    );
  const lift = () =>
    db.query("update auth.users set banned_until=null where id=$1", [buyer]);
  const drain = () => db.exec("select public.process_market_request_alerts()");
  const a = await offer(buyer, "GroupA", 70);
  await drain();
  const b = await offer(other, "GroupB", 50);
  await drain();
  const queued = await offer(buyer, "Queued", 30);
  const inbox = () =>
    db.query(
      "select n.reference_id,i.request_id from public.notifications n join public.market_request_alert_items i on n.id=i.notice_id where n.user_id=$1 and n.type='market_request_open'",
      [seller]
    );
  assert.equal((await inbox()).rows.length, 2);
  assert.equal(await balance(), 900);
  await suspend();
  assert.equal(await status(a), "open");
  await db.exec(readFileSync(new URL(migration, directory), "utf8"));
  assert.equal(await balance(), 1000);
  assert.equal(await status(a), "cancelled");
  assert.equal(await status(queued), "cancelled");
  assert.equal(await status(b), "open");
  assert.equal(
    await one(
      "select count(*)::int from public.market_request_alert_queue where buyer_id=$1",
      [buyer]
    ),
    0
  );
  await drain();
  assert.deepEqual((await inbox()).rows, [{ reference_id: b, request_id: b }]);
  await lift();
  assert.equal(await status(a), "cancelled");
  const c = await offer(buyer, "Temporary", 80);
  await db.exec("begin");
  await suspend();
  assert.equal(await balance(), 1000);
  await db.exec("rollback");
  assert.equal(await balance(), 920);
  assert.equal(await status(c), "open");
  await suspend();
  assert.equal(await status(c), "cancelled");
  assert.equal(await balance(), 1000);
  await suspend();
  assert.equal(await balance(), 1000);
  await lift();
  await db.exec(
    "update public.notifications set created_at=now()-interval '2 hours'"
  );
  const d = await offer(buyer, "Permanent", 90);
  await drain();
  assert.equal((await inbox()).rows.length, 2);
  await db.exec("select set_config('request.jwt.claim.sub','',false)");
  await db.query("select public.apply_account_ban_core($1,true,null)", [buyer]);
  assert.equal(await status(d), "cancelled");
  assert.equal(await balance(), 1000);
  assert.equal(
    await one(
      "select count(*)::int from public.notifications where type='market_request_open'"
    ),
    1
  );
  assert.equal(
    await one(
      "select count(*)::int from public.market_request_notification_limits"
    ),
    1
  );
  await db.query("select public.debit_karas($1,950)", [buyer]);
  await db.exec("select public.expire_market_requests()");
  await lift();
  assert.equal(await balance(), 50);
  assert.equal(await status(d), "cancelled");
  assert.equal(await status(b), "open");
});

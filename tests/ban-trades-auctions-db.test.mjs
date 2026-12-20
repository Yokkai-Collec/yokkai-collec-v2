import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("ban backfill closes both trade directions; temporary and permanent bans release only live commitments", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261220230000_cancel_banned_trades_auctions.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  const one = async (sql, params = []) =>
    Object.values((await db.query(sql, params)).rows[0])[0];
  const [subject, friend, other] = [randomUUID(), randomUUID(), randomUUID()];
  await db.exec(
    "alter table auth.users add column banned_until timestamptz,add column updated_at timestamptz;create table auth.sessions(user_id uuid)"
  );
  for (const [index, id] of [subject, friend, other].entries()) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo: "TradeBan" + index })]
    );
    await db.query(
      "update public.user_profiles set karas_balance=1000 where user_id=$1",
      [id]
    );
  }
  await db.query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted'),($2,$3,'accepted')",
    [subject, friend, other]
  );
  const auth = id =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [id ?? ""]);
  const trade = (a, b) =>
    one(
      "insert into public.trade_offers(from_user,to_user,offered_karas) values($1,$2,1) returning id",
      [a, b]
    );
  const status = id =>
    one("select status from public.trade_offers where id=$1", [id]);
  const suspend = () =>
    db.query(
      "update auth.users set banned_until=now()+interval '48 hours' where id=$1",
      [subject]
    );
  const unban = () =>
    db.query("update auth.users set banned_until=null where id=$1", [subject]);
  const balance = id =>
    one("select karas_balance from public.user_profiles where user_id=$1", [
      id
    ]);
  const card = await one(
    "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) values('test','ban-card','Card','Anime','SR','https://example.test/card.png') returning id"
  );
  const copy = user =>
    one(
      "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'SR') returning id",
      [user, card]
    );
  const auction = async user =>
    one(
      "insert into public.auctions(card_instance_id,seller_id,starting_price,current_price,duration_minutes,ends_at) values($1,$2,10,10,15,now()+interval '15 minutes') returning id",
      [await copy(user), user]
    );
  const bid = async (user, id, price) => {
    await auth(user);
    try {
      await db.query("select public.place_bid($1,$2)", [id, price]);
    } finally {
      await auth(null);
    }
  };
  const legacy = [];
  for (let i = 0; i < 17; i++)
    legacy.push(
      await (i % 2 ? trade(subject, friend) : trade(friend, subject))
    );
  const unrelated = await trade(friend, other);
  const quarantine = await trade(subject, friend);
  await db.query(
    "update public.trade_offers set status='quarantined' where id=$1",
    [quarantine]
  );
  const hold = await one(
    "insert into public.anticheat_quarantines(subject_type,subject_id,status,sender_user_id,recipient_user_id,evidence_confidence,economic_severity,expires_at) values('trade',$1,'AWAITING_REVIEW',$2,$3,'CORROBORATED','MEDIUM',now()+interval '1 hour') returning id",
    [quarantine, subject, friend]
  );
  await db.query(
    "insert into public.anticheat_trade_kara_holds values($1,$2,1)",
    [hold, subject]
  );
  const oldSale = await auction(subject);
  await bid(friend, oldSale, 20);
  await suspend();
  await db.exec(readFileSync(new URL(migration, directory), "utf8"));
  assert.equal(
    await one(
      "select count(*)::int from public.trade_offers where id=any($1::uuid[]) and status='cancelled'",
      [legacy]
    ),
    17
  );
  assert.equal(await balance(friend), 1000);
  assert.equal(await status(unrelated), "pending");
  await auth(friend);
  await assert.rejects(
    db.query("select public.respond_trade_offer($1,'accept')", [legacy[1]]),
    /TRADE_NOT_PENDING/
  );
  await assert.rejects(trade(friend, subject), /TRADE_NOT_PENDING/);
  // Directly exercise settlement's independent stale-offer guard.
  await assert.rejects(
    db.query(
      "select public.anticheat_settle_trade(t,null) from public.trade_offers t where t.id=$1",
      [legacy[1]]
    ),
    /TRADE_NOT_PENDING/
  );
  await assert.rejects(auction(subject), /AUCTION_CLOSED/);
  await auth(subject);
  await assert.rejects(
    db.query("select public.respond_trade_offer($1,'accept')", [legacy[0]]),
    /ACCOUNT_BANNED/
  );
  await auth(null);
  await unban();
  const offered = await copy(friend);
  const fresh = await one(
    "insert into public.trade_offers(from_user,to_user,offered_card_ids) values($1,$2,array[$3::uuid]) returning id",
    [friend, subject, offered]
  );
  const eligible = () =>
    one(
      "select public.market_request_copy_eligible(c) from public.user_cards c where id=$1 and user_id=$2",
      [offered, friend]
    );
  assert.equal(await eligible(), false);
  const listed = await auction(subject);
  const leading = await auction(friend);
  const losing = await auction(other);
  await bid(other, listed, 40);
  await bid(subject, leading, 50);
  await bid(subject, losing, 20);
  await bid(friend, losing, 60);
  assert.equal(await balance(subject), 950);
  await db.exec("begin");
  await suspend();
  assert.equal(await balance(subject), 1000);
  await db.exec("rollback");
  assert.equal(await balance(subject), 950);
  assert.equal(await status(fresh), "pending");
  await suspend();
  await suspend();
  assert.equal(await status(fresh), "cancelled");
  assert.equal(await eligible(), true);
  assert.equal(await balance(subject), 1000);
  assert.equal(await balance(other), 1000);
  assert.equal(await balance(friend), 940);
  assert.equal(
    await one("select count(*)::int from public.auctions where id=$1", [
      listed
    ]),
    0
  );
  assert.equal(
    await one(
      "select buyer_id is null and current_price=starting_price and status='active' from public.auctions where id=$1",
      [leading]
    ),
    true
  );
  assert.equal(
    await one(
      "select buyer_id=$2 and current_price=60 from public.auctions where id=$1",
      [losing, friend]
    ),
    true
  );
  assert.equal(
    await one("select count(*)::int from public.bids where bidder_id=$1", [
      subject
    ]),
    0
  );
  await unban();
  assert.equal(await status(fresh), "cancelled");
  await bid(subject, leading, 30);
  const incoming = await trade(friend, subject);
  await db.query("select public.apply_account_ban_core($1,true,null)", [
    subject
  ]);
  assert.equal(await status(incoming), "cancelled");
  assert.equal(await balance(subject), 1000);
  assert.equal(
    await one(
      "select metadata->>'refunded_karas' from public.admin_audit_logs where action='player.ban'"
    ),
    "30"
  );
  assert.equal(await status(quarantine), "quarantined");
  assert.equal(
    await one("select status from public.anticheat_quarantines where id=$1", [
      hold
    ]),
    "AWAITING_REVIEW"
  );
  assert.equal(
    await one(
      "select amount from public.anticheat_trade_kara_holds where quarantine_id=$1",
      [hold]
    ),
    1
  );
});

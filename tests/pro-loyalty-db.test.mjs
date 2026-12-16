import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("PRO loyalty follows the owner, retains renewals and disappears with access", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const owner = randomUUID(),
    bidder = randomUUID(),
    scope = "test:acct_fixture:price_fixture";
  const value = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0].result;
  const asUser = async (id, sql, args = []) => {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        id
      ]);
      return await value(sql, args);
    } finally {
      await db.exec("reset role");
    }
  };
  const equip = (id, month) =>
    asUser(id, "select public.equip_pro_badge($1) result", [month]);
  const lookup = id =>
    value("select public.billing_profile_cosmetics($1) result", [id]);
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
    values ($1,'{"pseudo":"LoyalSeller"}'),($2,'{"pseudo":"LoyalBuyer"}')`,
    [owner, bidder]
  );
  assert.equal((await lookup(owner)).proMonths, undefined);
  await db.query("insert into public.admin_users(user_id) values ($1)", [
    owner
  ]);
  await assert.rejects(equip(owner, 12), /PRO_REQUIRED/);
  await db.query("delete from public.admin_users where user_id=$1", [owner]);
  await assert.rejects(equip(owner, 0), /PRO_REQUIRED/);
  await assert.rejects(
    asUser(
      owner,
      "select badge_month result from public.pro_badge_preferences"
    ),
    /permission denied/
  );
  await assert.rejects(
    asUser(bidder, "select public.pro_loyalty_months($1) result", [owner]),
    /permission denied/
  );
  await db.query("select public.billing_set_entitlement_scope($1,true)", [
    scope
  ]);
  await db.query(
    `insert into public.billing_accounts(user_id,scope,active,status,period_end,verified_at)
     values ($1,$2,true,'active',now()+interval '1 month',clock_timestamp())`,
    [owner, scope]
  );
  assert.equal((await lookup(owner)).proMonths, 0);
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange(now()-interval '8 months 2 days',upper(coverage))) where user_id=$1 and source like 'test:%'",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set period_end=now()+interval '2 months' where user_id=$1",
    [owner]
  );
  const paid = await lookup(owner);
  assert.equal(paid.proMonths, 8);
  assert.equal(paid.proStreak, 8);
  assert.deepEqual(Object.keys(paid).sort(), [
    "active",
    "proMonths",
    "proStreak",
    "style",
    "titleId"
  ]);
  await db.query(
    "insert into public.pro_access_grants(user_id,reason) values ($1,'loyalty fixture')",
    [bidder]
  );
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange(now()-interval '1 year 3 days',upper(coverage))) where user_id=$1 and source ='grant'",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 12);
  await db.query(
    "update public.user_profiles set karas_balance=200 where user_id=$1",
    [bidder]
  );
  const lot = await value(
    `with c as (
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('loyalty-test','Loyalty Test','ANIME/MANGA','Fixture','SSR','https://example.test/card.png','test') returning id)
    insert into public.user_cards(user_id,card_id,rarity) select $1,id,'SSR' from c returning id result`,
    [owner]
  );
  const auction = await asUser(
    owner,
    "select public.create_auction($1,10,15) result",
    [lot]
  );
  await asUser(bidder, "select public.place_bid($1,20) result", [auction]);
  const detail = () =>
    asUser(owner, "select public.get_auction($1) result", [auction]);
  await assert.rejects(equip(owner, 9), /PRO_BADGE_LOCKED/);
  await assert.rejects(equip(owner, -1), /PRO_BADGE_LOCKED/);
  await assert.rejects(equip(bidder, 13), /PRO_BADGE_LOCKED/);
  await db.query("insert into public.admin_users(user_id) values ($1)", [
    owner
  ]);
  await assert.rejects(equip(owner, 13), /PRO_BADGE_LOCKED/);
  await assert.rejects(equip(owner, -1), /PRO_BADGE_LOCKED/);
  for (let month = 0; month <= 12; month++)
    assert.equal(await equip(owner, month), month);
  const adminStyle = await lookup(owner);
  assert.deepEqual(adminStyle, {
    ...paid,
    proBadgeMonth: 12,
    proBadgeOverride: true
  });
  const asViewer = await asUser(
    bidder,
    "select public.get_auction($1) result",
    [auction]
  );
  assert.equal(asViewer.sellerProBadgeMonth, 12);
  assert.equal(asViewer.sellerProBadgeOverride, true);
  assert.equal(asViewer.sellerProMonths, 8);
  assert.equal(
    await value(
      "select count(*)::int result from public.pro_badge_unlocks where user_id=$1",
      [owner]
    ),
    0
  );
  assert.equal(await equip(owner, null), null);
  assert.deepEqual(await lookup(owner), paid);
  await equip(owner, 12);
  await db.query("delete from public.admin_users where user_id=$1", [owner]);
  assert.deepEqual(await lookup(owner), paid);
  assert.equal((await detail()).sellerProBadgeMonth, null);
  await assert.rejects(equip(owner, 12), /PRO_BADGE_LOCKED/);
  assert.equal(await equip(owner, 3), 3);
  assert.equal((await lookup(owner)).proBadgeMonth, 3);
  assert.equal((await lookup(bidder)).proBadgeMonth, undefined);
  assert.equal(await equip(bidder, 0), 0);
  const before = await detail();
  assert.equal(before.sellerProBadgeMonth, 3);
  assert.equal(before.history[0].proBadgeMonth, 0);
  await assert.rejects(equip(owner, 12), /PRO_BADGE_LOCKED/);
  assert.equal((await lookup(owner)).proBadgeMonth, 3);
  assert.equal(before.sellerProMonths, 8);
  assert.equal(before.history[0].proMonths, 12);
  assert.equal(before.history[0].proStreak, 12);
  assert.equal(before.sellerProStreak, 8);
  await db.query(
    "update public.pro_access_grants set expires_at=now()-interval '1 day' where user_id=$1",
    [bidder]
  );
  await db.query(
    "update public.billing_accounts set risk_hold=true where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, undefined);
  assert.equal((await lookup(owner)).proBadgeMonth, undefined);
  await assert.rejects(equip(owner, 1), /PRO_REQUIRED/);
  const after = await detail();
  assert.equal(after.sellerProBadgeMonth, null);
  assert.equal(after.history[0].proBadgeMonth, null);
  assert.equal(after.history[0].proMonths, null);
  assert.equal(after.sellerProMonths, null);
  assert.equal(after.sellerProStreak, null);
  assert.equal(after.history[0].proStreak, null);
  await db.query(
    "update public.pro_access_grants set expires_at=null where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 12);
  assert.equal((await lookup(bidder)).proStreak, 0);
  await db.query(
    "update public.billing_accounts set risk_hold=false,period_end=now()-interval '2 days' where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set period_end=now()+interval '1 month' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 8);
  assert.equal((await lookup(owner)).proStreak, 0);
  await db.query("delete from public.pro_access_grants where user_id=$1", [
    bidder
  ]);
  await db.query(
    `insert into public.whop_live_accounts(user_id,whop_account_id,membership_id,member_id,product_id,variant_id,status,access_until,verified_at)
    values ($1,'biz_fixture','mem_fixture','mber_fixture','prod_fixture','plan_fixture','active',now()+interval '1 month',clock_timestamp())`,
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 12);
  assert.equal((await lookup(bidder)).proStreak, 0);
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange(now()-interval '6 months 1 day',upper(coverage))) where user_id=$1 and source ='whop'",
    [bidder]
  );
  await db.query(
    "update public.whop_live_accounts set access_until=now()+interval '2 months', verified_at=clock_timestamp() where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 12);
  // Six months on Whop overlap an existing year of uninterrupted coverage.
  assert.equal((await lookup(bidder)).proStreak, 12);
  // Move the grant to the past to simulate a real gap before the Whop period.
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange('2023-01-01 00:00Z','2024-01-01 00:00Z')) where user_id=$1 and source='grant'",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 18);
  assert.equal((await lookup(bidder)).proStreak, 6);
  const resumed = await detail();
  assert.equal(resumed.sellerProBadgeMonth, 3);
  assert.equal(resumed.history[0].proBadgeMonth, 0);
  assert.equal(await equip(bidder, null), null);
  assert.equal((await lookup(bidder)).proBadgeMonth, undefined);
  assert.equal((await detail()).history[0].proBadgeMonth, null);
  assert.equal(resumed.history[0].proMonths, 18);
  assert.equal(resumed.history[0].proStreak, 6);
  await db.query(
    "update public.whop_live_accounts set status='expired', access_until=now()-interval '1 day' where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, undefined);

  await assert.rejects(
    asUser(
      owner,
      "select coverage result from public.pro_loyalty_periods where user_id=$1",
      [owner]
    ),
    /permission denied/
  );
  // Two partial months separated by a long pause add up without crediting the gap.
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange(now()-interval '200 days',now()-interval '183 days'),tstzrange(now()-interval '16 days',now()+interval '1 month')) where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 1);
  assert.equal((await lookup(owner)).proStreak, 0);
  // Rescheduling a renewal before the period ends never breaks continuity.
  await db.query(
    "update public.billing_accounts set cancel_at_period_end=true, renewal_grace_until=null where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set cancel_at_period_end=false,period_end=now()+interval '2 months' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 1);
  // A returning subscriber keeps the same rank, even after a long break.
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange('2024-01-01 00:00Z','2024-09-01 00:00Z')) where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set status='canceled',active=false,period_end='2024-09-01 00:00Z' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, undefined);
  await db.query(
    "update public.billing_accounts set status='active',active=true,verified_at=clock_timestamp(),period_end=now()+interval '1 month' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 8);
  assert.equal((await lookup(owner)).proStreak, 0);
  const returning = await detail();
  assert.equal(returning.sellerProMonths, 8);
  assert.equal(returning.sellerProStreak, 0);
  // An expired period stops accruing even if there is no intervening webhook.
  await db.query(
    "update public.pro_loyalty_periods set coverage=tstzmultirange(tstzrange('2024-01-31 00:00Z','2024-02-29 00:00Z')) where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set period_end=now()+interval '1 month' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 1);
  assert.equal((await lookup(owner)).proStreak, 0);
});

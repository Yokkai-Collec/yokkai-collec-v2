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
  const lookup = id =>
    value("select public.billing_profile_cosmetics($1) result", [id]);
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
    values ($1,'{"pseudo":"LoyalSeller"}'),($2,'{"pseudo":"LoyalBuyer"}')`,
    [owner, bidder]
  );
  assert.equal((await lookup(owner)).proMonths, undefined);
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
    "update public.billing_accounts set loyalty_started_at=now()-interval '8 months 2 days' where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set period_end=now()+interval '2 months' where user_id=$1",
    [owner]
  );
  const paid = await lookup(owner);
  assert.equal(paid.proMonths, 8);
  assert.deepEqual(Object.keys(paid).sort(), [
    "active",
    "proMonths",
    "style",
    "titleId"
  ]);
  await db.query(
    "insert into public.pro_access_grants(user_id,reason) values ($1,'loyalty fixture')",
    [bidder]
  );
  await db.query(
    "update public.pro_access_grants set loyalty_started_at=now()-interval '1 year 3 days' where user_id=$1",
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
  const before = await detail();
  assert.equal(before.sellerProMonths, 8);
  assert.equal(before.history[0].proMonths, 12);
  await db.query(
    "update public.pro_access_grants set expires_at=now()-interval '1 day' where user_id=$1",
    [bidder]
  );
  await db.query(
    "update public.billing_accounts set risk_hold=true where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, undefined);
  const after = await detail();
  assert.equal(after.history[0].proMonths, null);
  assert.equal(after.sellerProMonths, null);
  await db.query(
    "update public.pro_access_grants set expires_at=null where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 0);
  await db.query(
    "update public.billing_accounts set risk_hold=false,period_end=now()-interval '2 days' where user_id=$1",
    [owner]
  );
  await db.query(
    "update public.billing_accounts set period_end=now()+interval '1 month' where user_id=$1",
    [owner]
  );
  assert.equal((await lookup(owner)).proMonths, 0);
  await db.query("delete from public.pro_access_grants where user_id=$1", [
    bidder
  ]);
  await db.query(
    `insert into public.whop_live_accounts(user_id,whop_account_id,membership_id,member_id,product_id,variant_id,status,access_until,verified_at)
    values ($1,'biz_fixture','mem_fixture','mber_fixture','prod_fixture','plan_fixture','active',now()+interval '1 month',clock_timestamp())`,
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 0);
  await db.query(
    "update public.whop_live_accounts set loyalty_started_at=now()-interval '6 months 1 day' where user_id=$1",
    [bidder]
  );
  await db.query(
    "update public.whop_live_accounts set access_until=now()+interval '2 months', verified_at=clock_timestamp() where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, 6);
  await db.query(
    "update public.whop_live_accounts set status='expired', access_until=now()-interval '1 day' where user_id=$1",
    [bidder]
  );
  assert.equal((await lookup(bidder)).proMonths, undefined);
});

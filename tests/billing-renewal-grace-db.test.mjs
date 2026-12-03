import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("renewal grace gives temporary game access without recording an unpaid period as paid", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const stripeUser = "00000000-0000-0000-0000-000000000001";
  const whopUser = "00000000-0000-0000-0000-000000000002";
  const scope = "live:acct_yokkai:price_pro";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
    values($1,'{"pseudo":"StripePlayer"}'),($2,'{"pseudo":"WhopPlayer"}')`,
    [stripeUser, whopUser]
  );
  await db.query(
    "update public.billing_entitlement_config set enabled=true,scope=$1 where singleton",
    [scope]
  );
  const gamePro = async user =>
    (await db.query("select public.billing_has_game_pro($1) as pro", [user]))
      .rows[0].pro;
  const { account } = (
    await db.query("select public.billing_claim($1,$2) as account", [
      stripeUser,
      scope
    ])
  ).rows[0];
  const { stamp } = (
    await db.query(
      "select floor(extract(epoch from clock_timestamp()))::int as stamp"
    )
  ).rows[0];
  const baseState = {
    active: false,
    status: "active",
    endsAt: stamp + 86400,
    cancelAtPeriodEnd: false
  };
  const saveStripe = state =>
    db.query(
      "select public.billing_save($1,$2,'cus_player',null,false,$3,null,false,false,false)",
      [account.id, account.lease_token, state]
    );
  await saveStripe({ ...baseState, renewalGraceUntil: stamp + 3500 });
  assert.equal(await gamePro(stripeUser), true);
  const stored = (
    await db.query(
      "select active, period_end from public.billing_accounts where user_id=$1",
      [stripeUser]
    )
  ).rows[0];
  assert.equal(stored.active, false);
  assert.equal(new Date(stored.period_end).getTime() / 1000, baseState.endsAt);
  await assert.rejects(
    saveStripe({ ...baseState, renewalGraceUntil: stamp + 7500 }),
    /BILLING_INVALID_STATE/
  );
  await assert.rejects(
    saveStripe({
      ...baseState,
      cancelAtPeriodEnd: true,
      renewalGraceUntil: stamp + 3500
    }),
    /BILLING_INVALID_STATE/
  );
  await saveStripe({ ...baseState, renewalGraceUntil: stamp - 1 });
  assert.equal(await gamePro(stripeUser), false);
  await saveStripe({ ...baseState, active: true, renewalScheduled: true });
  assert.equal(await gamePro(stripeUser), true);
  await saveStripe({ ...baseState, failedRenewalInvoice: "in_failed" });
  assert.equal(await gamePro(stripeUser), false);
  assert.equal(
    (
      await db.query(
        "select renewal_blocked_invoice_id from public.billing_accounts where user_id=$1",
        [stripeUser]
      )
    ).rows[0].renewal_blocked_invoice_id,
    "in_failed"
  );

  await db.query(
    `
    insert into public.whop_live_accounts
      (user_id,whop_account_id,membership_id,member_id,product_id,variant_id)
    values($1,'biz_yokkai','mem_player','mber_player','prod_pro','plan_pro')
  `,
    [whopUser]
  );
  const saveWhop = (status, access, paid, grace, cancel = false) =>
    db.query(
      `
    select public.billing_save_whop_checkout_state(
      'mem_player',$1,to_timestamp($2),clock_timestamp(),clock_timestamp(),$3,
      to_timestamp($4),to_timestamp($5)
    )
  `,
      [status, access, cancel, paid, grace]
    );
  await saveWhop("trialing", stamp - 1, null, null);
  await assert.rejects(
    saveWhop("active", null, stamp - 1, stamp + 7199),
    /BILLING_REVIEW_REQUIRED/
  );
  assert.equal(await gamePro(whopUser), false);
  await saveWhop("active", stamp - 60, stamp - 60, stamp + 7140);
  assert.equal(await gamePro(whopUser), true);
  await saveWhop("active", null, stamp - 60, stamp + 7140);
  assert.equal(await gamePro(whopUser), true);
  await assert.rejects(
    saveWhop("active", null, stamp - 60, stamp + 7141),
    /BILLING_REVIEW_REQUIRED/
  );
  await db.query(
    "update public.whop_live_accounts set verified_at=now()-interval '16 minutes'"
  );
  assert.equal(await gamePro(whopUser), false);
  await saveWhop("past_due", null, null, null);
  assert.equal(await gamePro(whopUser), false);
  await assert.rejects(
    saveWhop("active", null, stamp - 60, stamp + 7140),
    /BILLING_REVIEW_REQUIRED/
  );
  await saveWhop("active", stamp + 86400, stamp + 86400, stamp + 93600);
  assert.equal(await gamePro(whopUser), true);
  await db.exec("set role authenticated");
  await assert.rejects(
    saveWhop("active", null, stamp - 60, stamp + 7140),
    /permission denied/
  );
  await db.exec("reset role");
});

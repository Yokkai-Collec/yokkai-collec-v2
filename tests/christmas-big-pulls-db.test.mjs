import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const change = "20261210170000_christmas_first_ownership.sql";
const directory = new URL("../supabase/migrations/", import.meta.url);

test("Christmas packs retain original ownership and repair only untransferred pulls", async t => {
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < change)
      .sort()
  });
  t.after(() => db.close());
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  const player = "09120000-0000-4000-8000-000000000001";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1, jsonb_build_object('pseudo','ChristmasPull'))",
    [player]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    player
  ]);
  await db.exec(`update public.christmas_event set starts_on=current_date-1, ends_on=current_date+14;
    select public.publish_christmas_cards();`);
  const open = async () => {
    const { rows } = await db.query(
      "insert into public.christmas_packs(user_id,kind,request_id) values($1,'advent',gen_random_uuid()) returning id",
      [player]
    );
    return (
      await db.query("select public.open_christmas_booster($1) cards", [
        rows[0].id
      ])
    ).rows[0].cards;
  };
  const pulls = async () =>
    (await db.query("select public.get_recent_big_pulls(50) pulls")).rows[0]
      .pulls;
  const old = await open();
  const lr = old.find(card => card.rarity === "LR");
  assert.ok(lr);
  assert.equal(
    (await pulls()).some(card => card.instanceId === lr.instanceId),
    false
  );
  // Transfers update the acquisition timestamp, even when a copy returns to its opener.
  const transferred = old.find(card => card.instanceId !== lr.instanceId);
  await db.query(
    "update public.user_cards set date_obtention=date_obtention+interval '1 second' where id=$1",
    [transferred.instanceId]
  );
  await db.query(
    "insert into public.auctions(card_instance_id,seller_id,starting_price,duration_minutes,ends_at,current_price) values($1,$2,10,60,now()+interval '1 hour',10)",
    [lr.instanceId, player]
  );
  const auctionBefore = (
    await db.query(
      "select to_jsonb(a) value from public.auctions a where card_instance_id=$1",
      [lr.instanceId]
    )
  ).rows[0].value;
  await db.exec(readFileSync(new URL(change, directory), "utf8"));
  assert.deepEqual(
    (
      await db.query(
        "select to_jsonb(a) value from public.auctions a where card_instance_id=$1",
        [lr.instanceId]
      )
    ).rows[0].value,
    auctionBefore
  );
  await assert.rejects(
    db.query("update public.user_cards set is_first_owner=false where id=$1", [
      lr.instanceId
    ]),
    /CARD_FROZEN/
  );
  assert.ok((await pulls()).some(card => card.instanceId === lr.instanceId));
  assert.equal(
    (
      await db.query(
        "select is_first_owner from public.user_cards where id=$1",
        [transferred.instanceId]
      )
    ).rows[0].is_first_owner,
    false
  );
  await db.query("delete from public.christmas_packs where user_id=$1", [
    player
  ]);
  const fresh = await open();
  assert.equal(
    (
      await db.query(
        "select bool_and(is_first_owner) original from public.user_cards where id=any($1::uuid[])",
        [fresh.map(card => card.instanceId)]
      )
    ).rows[0].original,
    true
  );
  for (const card of fresh.filter(card => card.rarity === "LR")) {
    assert.ok(
      (await pulls()).some(pull => pull.instanceId === card.instanceId)
    );
  }
});

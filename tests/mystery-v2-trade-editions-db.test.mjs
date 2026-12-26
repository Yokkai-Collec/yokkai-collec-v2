import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("compact trades expose only eligible Mystery copies and refresh on provenance changes", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const value = async (sql, ...args) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const [viewer, friend, stranger] = [randomUUID(), randomUUID(), randomUUID()];
  for (const [i, id] of [viewer, friend, stranger].entries())
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo: "Trader" + i })]
    );
  await db.query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    [viewer, friend]
  );
  const card =
    await value(`insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url)
    values ('fixture','trade-ssr','Trade SSR','Anime','SSR','https://example.test/card.png') returning id`);
  const copy = (owner, locked = false, evolved = false) =>
    value(
      "insert into public.user_cards(user_id,card_id,rarity,is_locked,is_evolved,is_shiny) values($1,$2,'SSR',$3,$4,$4) returning id",
      owner,
      card,
      locked,
      evolved
    );
  const normal = await copy(viewer);
  const special = await copy(viewer);
  const infinity = await copy(friend, false, true);
  const locked = await copy(friend, true);
  const listed = await copy(friend);
  const unrelated = await copy(stranger);
  await db.query(
    `insert into public.auctions(card_instance_id,seller_id,starting_price,current_price,duration_minutes,ends_at)
    values($1,$2,10,10,60,now()+interval '1 hour')`,
    [listed, friend]
  );
  const refresh = async (revision, partner = friend) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      viewer
    ]);
    await db.exec("set role authenticated");
    try {
      return await value(
        "select public.get_trade_context_if_changed($1,$2)",
        partner,
        revision
      );
    } finally {
      await db.exec("reset role");
    }
  };
  await assert.rejects(refresh(null, stranger), /FRIENDS_ONLY/);
  const first = await refresh(null);
  assert.deepEqual(first.value.mysteryEditions, {});
  const stamp = (id, evolved = null) =>
    db.query(
      `insert into public.mystery_special_editions(card_id,card_instance_id,evolved_instance_id,auction_id,closed_at,participants)
      values($1,$2,$3,gen_random_uuid(),'2026-12-24T20:00:00Z',111)`,
      [card, id, evolved]
    );
  for (const id of [locked, listed, unrelated]) await stamp(id);
  assert.deepEqual(await refresh(first.revision), { revision: first.revision });
  await stamp(special);
  await stamp(randomUUID(), infinity);
  const updated = await refresh(first.revision);
  const editions = updated.value.mysteryEditions;
  assert.notEqual(first.revision, updated.revision);
  assert.deepEqual(Object.keys(editions), [special, infinity].sort());
  assert.equal(editions[normal], undefined);
  for (const id of [special, infinity]) {
    assert.deepEqual(Object.keys(editions[id]).sort(), [
      "closedAt",
      "participants"
    ]);
    assert.equal(editions[id].participants, 111);
    assert.equal(
      Date.parse(editions[id].closedAt),
      Date.parse("2026-12-24T20:00:00Z")
    );
  }
  assert.deepEqual(await refresh(updated.revision), {
    revision: updated.revision
  });
});

import test from "node:test";
import assert from "node:assert/strict";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("trade context counts all of the viewer's variants without exposing locked partner cards", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const owner = "d9100000-0000-4000-8000-000000000001";
  const friend = "d9100000-0000-4000-8000-000000000002";
  const stranger = "d9100000-0000-4000-8000-000000000003";
  for (const [id, pseudo] of [
    [owner, "OwnedViewer"],
    [friend, "OwnedFriend"],
    [stranger, "OwnedStranger"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data)values($1,$2)",
      [id, JSON.stringify({ pseudo })]
    );
  }
  await db.query(
    "insert into public.friendships(user_id,friend_id,status)values($1,$2,'accepted')",
    [owner, friend]
  );
  const card = (
    await db.query(
      "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url)values('test','trade-owned','Owned Fixture','ANIME/MANGA','SSR','https://example.test/owned.png')returning id"
    )
  ).rows[0].id;
  const insert = async (user, locked = false, shiny = false, evolved = false) =>
    (
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity,is_locked,is_shiny,is_evolved)values($1,$2,'SSR',$3,$4,$5)returning id",
        [user, card, locked, shiny, evolved]
      )
    ).rows[0].id;
  const normal = await insert(owner);
  await insert(owner, true);
  const listed = await insert(owner);
  await insert(owner, true, true);
  await insert(owner, true, true, true);
  const partnerNormal = await insert(friend);
  await insert(friend, true);
  await db.query(
    "insert into public.auctions(card_instance_id,seller_id,starting_price,current_price,duration_minutes,ends_at)values($1,$2,10,10,60,now()+interval '1 hour')",
    [listed, owner]
  );
  const call = async (viewer, partner) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      viewer
    ]);
    await db.exec("set role authenticated");
    try {
      return (
        await db.query("select public.get_trade_context($1) value", [partner])
      ).rows[0].value;
    } finally {
      await db.exec("reset role");
    }
  };
  const context = await call(owner, friend);
  assert.deepEqual(
    context.ownCards.map(c => c.instanceId),
    [normal]
  );
  assert.deepEqual(
    context.friendCards.map(c => c.instanceId),
    [partnerNormal]
  );
  const variants = context.ownedVariants.sort(
    (a, b) =>
      Number(a.shiny) - Number(b.shiny) ||
      Number(a.isEvolved) - Number(b.isEvolved)
  );
  assert.deepEqual(variants, [
    { id: card, rarity: "SSR", shiny: false, isEvolved: false, count: 3 },
    { id: card, rarity: "SSR", shiny: true, isEvolved: false, count: 1 },
    { id: card, rarity: "SSR", shiny: true, isEvolved: true, count: 1 }
  ]);
  assert.deepEqual(context.friendOwnedVariants, [
    { id: card, rarity: "SSR", shiny: false, isEvolved: false, count: 2 }
  ]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    friend
  ]);
  const compact = (
    await db.query("select public.get_trade_context_compact($1) value", [owner])
  ).rows[0].value;
  assert.ok(
    compact.friendOwned.some(([, flags, count]) => flags === 0 && count === 3)
  );
  const refresh = async revision =>
    (
      await db.query("select public.get_trade_context_if_changed($1,$2) v", [
        owner,
        revision
      ])
    ).rows[0].v;
  const offers = async revision =>
    (
      await db.query("select public.get_trade_offers_if_changed(null,$1) v", [
        revision
      ])
    ).rows[0].v;
  await db.exec("set role authenticated");
  const original = await refresh(null);
  assert.deepEqual(original.value, compact);
  assert.deepEqual(await refresh(original.revision), {
    revision: original.revision
  });
  const empty = await offers(null);
  assert.deepEqual(empty.value.items, []);
  assert.deepEqual(await offers(empty.revision), { revision: empty.revision });
  await db.exec("reset role");
  await db.query(
    "insert into public.trade_offers(from_user,to_user,offered_karas,status) values($1,$2,10,'pending')",
    [friend, owner]
  );
  const pending = await offers(empty.revision);
  assert.equal(pending.value.items[0].status, "pending");
  await db.query(
    "update public.trade_offers set status='cancelled' where id=$1",
    [pending.value.items[0].id]
  );
  assert.equal(
    (await offers(pending.revision)).value.items[0].status,
    "cancelled"
  );
  await db.query("update public.user_cards set is_locked=true where id=$1", [
    normal
  ]);
  assert.equal((await refresh(original.revision)).value.other.length, 0);
  await db.query("update public.user_cards set is_locked=false where id=$1", [
    normal
  ]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    stranger
  ]);
  await assert.rejects(refresh(original.revision), /FRIENDS_ONLY/);
  assert.deepEqual((await offers(pending.revision)).value.items, []);
  const reverse = await call(friend, owner);
  assert.deepEqual(reverse.ownedVariants, [
    { id: card, rarity: "SSR", shiny: false, isEvolved: false, count: 2 }
  ]);
  await assert.rejects(call(stranger, friend), /FRIENDS_ONLY/);
  await assert.rejects(call("", friend), /AUTH_REQUIRED/);
  const privileges = (
    await db.query(
      "select has_function_privilege('anon','public.get_trade_context(uuid)','execute') anon,has_function_privilege('authenticated','public.get_trade_context(uuid)','execute') player"
    )
  ).rows[0];
  assert.deepEqual(privileges, { anon: false, player: true });
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("login effects are unlimited per copy, never global, for sale or transferable", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = randomUUID();
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
    [user, JSON.stringify({ pseudo: "CardEffectPlayer" })]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const cards = [];
  for (const rarity of ["C", "LR", "LR"]) {
    const card = await db.query(
      `with catalogue as (
      insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
      values($2,'Login Effect','ANIME/MANGA',$3,'https://example.test/card.png','test')
      returning id,rarete_base)
      insert into public.user_cards(user_id,card_id,rarity)
      select $1,id,rarete_base from catalogue returning id`,
      [user, randomUUID(), rarity]
    );
    cards.push(card.rows[0].id);
  }
  const rpc = async (sql, params = []) => {
    await db.exec("set role authenticated");
    try {
      return (await db.query("select public." + sql + " as result", params))
        .rows[0].result;
    } finally {
      await db.exec("reset role");
    }
  };
  const inventory = () => rpc("get_my_card_cosmetics()");
  const equip = (id, animation) =>
    rpc("set_card_cosmetic_loadout($1,$2)", [
      id,
      JSON.stringify({ animation })
    ]);
  await db.query(
    "insert into public.daily_login_rewards(user_id,total) values($1,89)",
    [user]
  );
  for (const [day, id] of [
    [90, "comet"],
    [120, "prism"]
  ]) {
    await db.query(
      "update public.daily_login_rewards set total=$1,claimed_on=null,shown_on=null where user_id=$2",
      [day - 1, user]
    );
    assert.equal((await inventory()).copies[id], undefined);
    await assert.rejects(equip(cards[0], id), /COSMETIC_NOT_OWNED/);
    const visit = await rpc("daily_login_bonus('visit')");
    const claim = await rpc("daily_login_bonus('claim',$1)", [visit.day]);
    assert.equal(claim.total, day);
    assert.deepEqual(claim.worn, []);
    await assert.rejects(
      rpc("daily_login_bonus('wear',null,$1)", [id]),
      /LEGACY_NOT_UNLOCKED/
    );
    assert.ok(
      !(await rpc("get_card_cosmetic_shop()")).items.some(
        item => item.id === id
      )
    );
    await assert.rejects(
      rpc("buy_card_cosmetic($1,1,1,gen_random_uuid())", [id]),
      /COSMETIC_UNAVAILABLE/
    );
    const first = await equip(cards[0], id);
    assert.equal(first.equipped[cards[0]].animation, id);
    assert.equal(first.equipped[cards[2]], undefined);
    const both = await equip(cards[1], id);
    assert.equal(both.copies[id].unlimited, true);
    assert.equal(both.copies[id].available, 1);
    assert.equal(both.equipped[cards[0]].animation, id);
    assert.equal(both.equipped[cards[1]].animation, id);
    const removed = await equip(cards[0], null);
    assert.equal(removed.equipped[cards[0]], undefined);
    assert.equal(removed.equipped[cards[1]].animation, id);
  }
  assert.deepEqual(
    (
      await db.query(
        "select public.trade_cosmetics_for_cards($1::uuid[]) as cosmetics",
        [cards]
      )
    ).rows[0].cosmetics,
    {}
  );
  const lot = await rpc("create_auction($1,10,15)", [cards[1]]);
  assert.deepEqual(
    (
      await db.query(
        "select cosmetic_loadout from public.auctions where id=$1",
        [lot]
      )
    ).rows[0].cosmetic_loadout,
    {}
  );
  await assert.rejects(equip(cards[1], "comet"), /CARD_FROZEN/);
  assert.equal(
    (await equip(cards[2], "prism")).equipped[cards[2]].animation,
    "prism"
  );
});

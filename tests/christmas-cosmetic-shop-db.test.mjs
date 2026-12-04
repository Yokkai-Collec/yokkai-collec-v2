import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("the Christmas back and LR effect are sold only during the season and can be equipped afterward", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());

  const player = randomUUID();
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,jsonb_build_object('pseudo','ChristmasCosmetics'))",
    [player]
  );
  await db.query(
    "update public.user_profiles set karas_balance=6000 where user_id=$1",
    [player]
  );

  const call = async (sql, params = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      player
    ]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(sql, params)).rows[0]?.result;
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }
  };
  const shop = () => call("select public.get_card_cosmetic_shop() result");
  const buy = (id, price) =>
    call("select public.buy_card_cosmetic($1,$2,1,$3) result", [
      id,
      price,
      randomUUID()
    ]);
  const equip = (card, id) =>
    call("select public.set_card_cosmetic($1,'animation',$2) result", [
      card,
      id
    ]);

  await db.exec(`update public.christmas_event
    set starts_on=public.christmas_day(now())+1, ends_on=public.christmas_day(now())+16`);
  const closed = await shop();
  assert.ok(!closed.items.some(item => item.id.startsWith("christmas_frame_")));
  await assert.rejects(buy("christmas_frame_lr", 2500), /COSMETIC_UNAVAILABLE/);
  assert.ok(!closed.items.some(item => item.id === "christmas_star"));
  await assert.rejects(buy("christmas_star", 2500), /COSMETIC_UNAVAILABLE/);

  const today = (
    await db.query(
      "select public.christmas_day(clock_timestamp())::text as today"
    )
  ).rows[0].today;
  await db.query(
    `insert into public.christmas_event(singleton,starts_on,ends_on,tree_goal)
     values(true,$1::date,$1::date + 15,250000)
     on conflict (singleton) do update
       set starts_on=excluded.starts_on, ends_on=excluded.ends_on`,
    [today]
  );

  const active = await shop();
  const event = await call("select public.get_christmas_event() result");
  assert.deepEqual(
    active.items
      .filter(item => item.id.startsWith("christmas_frame_"))
      .map(item => [item.id, item.price, item.saleEndsAt])
      .sort((a, b) => a[0].localeCompare(b[0])),
    [["christmas_frame_lr", 2500, event.endsAt]]
  );
  await assert.rejects(
    buy("christmas_frame_ssr", 2000),
    /COSMETIC_UNAVAILABLE/
  );
  assert.equal((await buy("christmas_frame_lr", 2500)).balance, 3500);
  const back = active.items.find(item => item.id === "christmas_star");
  assert.equal(back?.price, 2500);
  assert.equal(back.saleEndsAt, event.endsAt);
  assert.equal((await buy("christmas_star", 2500)).balance, 1000);

  const createCard = async rarity => {
    const sourceId = `christmas-effect-test-${rarity.toLowerCase()}-${randomUUID()}`;
    const cardId = (
      await db.query(
        `insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source,event_only)
         values($1,$2,'ANIME/MANGA',$3,'https://example.test/card.png','test',false)
         returning id`,
        [sourceId, `Effect Test ${rarity}`, rarity]
      )
    ).rows[0].id;
    return (
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,$3) returning id",
        [player, cardId, rarity]
      )
    ).rows[0].id;
  };
  const ssrCard = await createCard("SSR");
  const lrCard = await createCard("LR");

  await db.query(
    `insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid,quantity)
     values($1,'christmas_frame_ssr',2000,1)`,
    [player]
  );
  await assert.rejects(
    equip(ssrCard, "christmas_frame_ssr"),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(lrCard, "christmas_frame_lr");
  await assert.rejects(
    equip(lrCard, "christmas_frame_ssr"),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await assert.rejects(
    equip(ssrCard, "christmas_frame_lr"),
    /COSMETIC_CARD_INELIGIBLE/
  );

  await db.query(
    `update public.christmas_event
     set starts_on=$1::date - 15, ends_on=$1::date where singleton`,
    [today]
  );
  const ended = await shop();
  assert.ok(!ended.items.some(item => item.id.startsWith("christmas_frame_")));
  await assert.rejects(buy("christmas_frame_lr", 2500), /COSMETIC_UNAVAILABLE/);

  const ownedBack = ended.items.find(item => item.id === "christmas_star");
  assert.equal(ownedBack?.quantity, 1);
  assert.equal(ownedBack.saleEndsAt, undefined);
  await assert.rejects(buy("christmas_star", 2500), /COSMETIC_UNAVAILABLE/);
  await call(
    "select public.set_my_invocation_card_back('christmas_star') result"
  );
  const equippedBack = await db.query(
    "select cosmetic_id from public.invocation_card_backs where user_id=$1",
    [player]
  );
  assert.equal(equippedBack.rows[0]?.cosmetic_id, "christmas_star");

  await equip(lrCard, "christmas_frame_lr");
  const inventory = await call("select public.get_my_card_cosmetics() result");
  assert.equal(inventory.copies.christmas_frame_ssr.quantity, 1);
});

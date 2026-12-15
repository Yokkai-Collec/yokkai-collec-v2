import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("pre-existing auction and trade snapshots keep Infinity finishes after the slot migration", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261130143200_combine_card_cosmetics.sql";
  const migrations = readdirSync(directory)
    .filter(name => name.endsWith(".sql") && name < migration)
    .sort();
  const { db } = await replayMigrations({ migrations });
  t.after(() => db.close());

  const seller = randomUUID();
  const buyer = randomUUID();
  const finish = "infinity_lightning";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
     values($1,'{"pseudo":"LegacyEffectsSeller"}'),($2,'{"pseudo":"LegacyEffectsBuyer"}')`,
    [seller, buyer]
  );
  await db.query(
    "update public.user_profiles set karas_balance=100 where user_id=$1",
    [buyer]
  );
  await db.query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    [seller, buyer]
  );
  const {
    rows: [{ id: lot }, { id: offered }, { id: requested }]
  } = await db.query(
    `with catalogue as (
       insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
       values('legacy-effects','Legacy Effects','ANIME/MANGA','LR','https://example.test/card.png','test')
       returning id
     )
     insert into public.user_cards(user_id,card_id,rarity,is_evolved)
     select owner, id, 'LR', true from catalogue cross join unnest(array[$1,$1,$2]::uuid[]) owner
     returning id`,
    [seller, buyer]
  );
  await db.query(
    "insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid) values($1,$2,2,5000)",
    [seller, finish]
  );
  const call = async (player, sql, params) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      player
    ]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(sql, params)).rows[0]?.result;
    } finally {
      await db.exec("reset role");
    }
  };
  for (const card of [lot, offered]) {
    await call(seller, "select public.set_card_cosmetic($1,'animation',$2)", [
      card,
      finish
    ]);
  }
  const auction = await call(
    seller,
    "select public.create_auction($1,10,15) result",
    [lot]
  );
  const trade = await call(
    seller,
    "select public.create_trade_offer($1,array[$2]::uuid[],0,array[$3]::uuid[]) result",
    [buyer, offered, requested]
  );

  await db.exec(readFileSync(new URL(migration, directory), "utf8"));
  await call(buyer, "select public.place_bid($1,20) result", [auction]);
  await db.query("update public.auctions set ends_at=now() where id=$1", [
    auction
  ]);
  await db.exec("select public.settle_expired_auctions()");
  assert.equal(
    await call(buyer, "select public.respond_trade_offer($1,'accept') result", [
      trade
    ]),
    true
  );

  const buyerInventory = await call(
    buyer,
    "select public.get_my_card_cosmetics() result"
  );
  assert.deepEqual(buyerInventory.equipped, {
    [lot]: { finish },
    [offered]: { finish }
  });
  assert.deepEqual(buyerInventory.copies[finish], {
    quantity: 2,
    available: 0
  });
});

test("auctions and trades transfer the advertised effects with their cards", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());

  const seller = randomUUID();
  const buyer = randomUUID();
  const animation = "showcase_sparkles_lr";
  const filter = "violet_dusk";
  const finish = "infinity_lightning";
  const loadout = { animation, filter, finish };
  const one = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0]?.result;
  const asUser = async (user, sql, args = []) => {
    await db.exec("set role authenticated");
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        user
      ]);
      return await one(sql, args);
    } finally {
      await db.exec("reset role");
    }
  };
  const inventory = user =>
    asUser(user, "select public.get_my_card_cosmetics() result");
  const equip = (user, card, kind, effect) =>
    asUser(user, "select public.set_card_cosmetic($1,$2,$3) result", [
      card,
      kind,
      effect
    ]);
  const list = card =>
    asUser(seller, "select public.create_auction($1,10,15) result", [card]);
  const detail = auction =>
    asUser(buyer, "select public.get_auction($1) result", [auction]);
  const ownerOf = card =>
    one("select user_id result from public.user_cards where id=$1", [card]);

  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
     values($1,'{"pseudo":"EffectsSeller"}'),($2,'{"pseudo":"EffectsBuyer"}')`,
    [seller, buyer]
  );
  await db.query(
    "update public.user_profiles set karas_balance=100 where user_id=any($1::uuid[])",
    [[seller, buyer]]
  );
  const catalogue = await one(
    `insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
     values('auction-effects','Auction Effects','ANIME/MANGA','LR','https://example.test/card.png','test')
     returning id result`
  );
  const addCopy = user =>
    one(
      "insert into public.user_cards(user_id,card_id,rarity,is_evolved) values($1,$2,'LR',true) returning id result",
      [user, catalogue]
    );
  const saleCard = await addCopy(seller);
  const cancelledCard = await addCopy(seller);
  const plainCard = await addCopy(seller);
  const tradeCard = await addCopy(buyer);
  await db.query(
    `insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid)
     values($1,$3,3,4500),($1,$4,1,400),($2,$3,1,1500),($1,$5,1,2500),($2,$5,1,2500)`,
    [seller, buyer, animation, filter, finish]
  );
  for (const card of [saleCard, cancelledCard, plainCard]) {
    await equip(seller, card, "animation", animation);
  }
  await equip(seller, saleCard, "filter", filter);
  await equip(seller, saleCard, "finish", finish);
  await equip(buyer, tradeCard, "animation", animation);
  await equip(buyer, tradeCard, "finish", finish);
  await equip(seller, plainCard, "animation", null);

  const auction = await list(saleCard);
  const cancelled = await list(cancelledCard);
  const plain = await list(plainCard);
  assert.deepEqual((await detail(auction)).card.cosmetics, loadout);
  assert.deepEqual((await detail(plain)).card.cosmetics, {});
  for (const [query, params] of [
    ["select public.browse_auctions_page() result"],
    ["select public.list_auctions_page() result"],
    ["select public.list_auctions() result"],
    ["select public.get_profile_active_auctions($1) result", [seller]]
  ]) {
    const result = await asUser(buyer, query, params);
    const listings = result.items ?? result;
    assert.deepEqual(
      listings.find(item => item.id === auction)?.card.cosmetics,
      loadout
    );
  }
  await assert.rejects(
    equip(seller, saleCard, "animation", null),
    /CARD_FROZEN/
  );
  await assert.rejects(
    equip(seller, plainCard, "animation", animation),
    /CARD_FROZEN/
  );
  assert.deepEqual((await inventory(seller)).copies[animation], {
    quantity: 3,
    available: 1
  });
  await asUser(seller, "select public.cancel_auction($1) result", [cancelled]);
  assert.deepEqual((await inventory(seller)).equipped[cancelledCard], {
    animation
  });

  for (const id of [auction, plain]) {
    await asUser(buyer, "select public.place_bid($1,20) result", [id]);
    await db.query("update public.auctions set ends_at=now() where id=$1", [
      id
    ]);
  }
  await db.exec("select public.settle_expired_auctions()");
  await db.exec("select public.settle_expired_auctions()");
  assert.equal(await ownerOf(saleCard), buyer);
  assert.equal(await ownerOf(plainCard), buyer);
  assert.equal(
    await one(
      "select count(*)::int result from public.user_cards where id=any($1::uuid[]) and karas_eligible_at between date_obtention+interval '48 hours' and date_obtention+interval '48 hours 1 minute'",
      [[saleCard, plainCard]]
    ),
    2
  );
  const sellerAfterSale = await inventory(seller);
  const buyerAfterSale = await inventory(buyer);
  assert.deepEqual(buyerAfterSale.equipped[saleCard], loadout);
  assert.equal(buyerAfterSale.equipped[plainCard], undefined);
  assert.deepEqual(buyerAfterSale.copies[animation], {
    quantity: 2,
    available: 0
  });
  assert.deepEqual(buyerAfterSale.copies[filter], {
    quantity: 1,
    available: 0
  });
  assert.deepEqual(sellerAfterSale.copies[animation], {
    quantity: 2,
    available: 1
  });
  assert.equal(sellerAfterSale.copies[filter], undefined);
  assert.equal(sellerAfterSale.copies[finish], undefined);
  assert.deepEqual(buyerAfterSale.copies[finish], {
    quantity: 2,
    available: 0
  });
  assert.equal(sellerAfterSale.equipped[saleCard], undefined);
  assert.deepEqual((await detail(auction)).card.cosmetics, loadout);

  await equip(buyer, saleCard, "filter", null);
  await equip(buyer, plainCard, "filter", filter);
  assert.deepEqual((await inventory(buyer)).equipped[plainCard], { filter });
  assert.deepEqual((await detail(auction)).card.cosmetics, loadout);
  await db.query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    [seller, buyer]
  );
  await equip(buyer, plainCard, "filter", null);
  await equip(buyer, tradeCard, "filter", filter);
  const makeOffer = () =>
    asUser(
      seller,
      "select public.create_trade_offer($1,array[$2]::uuid[],0,array[$3]::uuid[]) result",
      [buyer, cancelledCard, tradeCard]
    );
  const respond = (id, action = "accept") =>
    asUser(buyer, "select public.respond_trade_offer($1,$2) result", [
      id,
      action
    ]);
  const context = await asUser(
    seller,
    "select public.get_trade_context($1) result",
    [buyer]
  );
  assert.deepEqual(
    context.ownCards.find(card => card.instanceId === cancelledCard)?.cosmetics,
    { animation }
  );
  assert.deepEqual(
    context.friendCards.find(card => card.instanceId === tradeCard)?.cosmetics,
    loadout
  );
  const compact = await asUser(
    seller,
    "select public.get_trade_context_compact($1) result",
    [buyer]
  );
  assert.deepEqual(compact.cosmetics[cancelledCard], { animation });
  assert.deepEqual(compact.cosmetics[tradeCard], loadout);
  const staleOffer = await makeOffer();
  await equip(buyer, tradeCard, "filter", null);
  await assert.rejects(respond(staleOffer), /TRADE_COSMETICS_CHANGED/);
  assert.equal(await ownerOf(cancelledCard), seller);
  assert.equal(await ownerOf(tradeCard), buyer);
  assert.equal(await respond(staleOffer, "decline"), false);

  await equip(buyer, tradeCard, "filter", filter);
  const offer = await makeOffer();
  assert.equal(await respond(offer), true);
  await assert.rejects(
    respond(offer),
    /TRADE_NOT_PENDING|TRADE_ALREADY_ACCEPTED/
  );
  assert.equal(await ownerOf(cancelledCard), buyer);
  assert.equal(await ownerOf(tradeCard), seller);
  const sellerAfterTrade = await inventory(seller);
  const buyerAfterTrade = await inventory(buyer);
  assert.deepEqual(buyerAfterTrade.equipped[cancelledCard], { animation });
  assert.deepEqual(sellerAfterTrade.equipped[tradeCard], loadout);
  assert.deepEqual(sellerAfterTrade.copies[filter], {
    quantity: 1,
    available: 0
  });
  assert.equal(buyerAfterTrade.copies[filter], undefined);
  assert.deepEqual(sellerAfterTrade.copies[finish], {
    quantity: 1,
    available: 0
  });
  assert.deepEqual(buyerAfterTrade.copies[finish], {
    quantity: 1,
    available: 0
  });
  assert.deepEqual(sellerAfterTrade.copies[animation], {
    quantity: 2,
    available: 1
  });
  assert.deepEqual(buyerAfterTrade.copies[animation], {
    quantity: 2,
    available: 0
  });
  await equip(seller, tradeCard, "filter", null);
  for (const query of ["list_trade_offers()", "list_trade_offers_page()"]) {
    for (const participant of [seller, buyer]) {
      const result = await asUser(participant, `select public.${query} result`);
      const offers = result.items ?? result;
      const displayed = offers.find(item => item.id === offer);
      assert.deepEqual(displayed?.offeredCards[0].cosmetics, { animation });
      assert.deepEqual(displayed?.requestedCards[0].cosmetics, loadout);
    }
  }
});

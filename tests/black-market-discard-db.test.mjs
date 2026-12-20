import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("player discards recover only LR #1 and Shiny, without Infinity", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const query = async (sql, ...args) => (await db.query(sql, args)).rows;
  const one = async (sql, ...args) => (await query(sql, ...args))[0]?.v;
  const owner = randomUUID(),
    buyer = randomUUID();
  await query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"RecycleOwner"}'),($2,'{"pseudo":"RecycleBuyer"}')`,
    owner,
    buyer
  );
  const card = (name, rarity = "LR") =>
    one(
      `insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values ($1,$1,'ANIME/MANGA','Recycle',$2,'https://example.test/a','test') returning id v`,
      name,
      rarity
    );
  const copy = (catalogue, shiny = false) =>
    one(
      `insert into public.user_cards(user_id,card_id,rarity,is_shiny)
    select $1,id,rarete_base,$3 from public.cards where id=$2 returning id v`,
      owner,
      catalogue,
      shiny
    );
  const login = id =>
    one("select set_config('request.jwt.claim.sub',$1,false) v", id);
  const stock = () =>
    query(
      "select card_instance_id id, is_shiny shiny,is_evolved infinity,public.auction_first_lr_copy_source(card_instance_id) badge from public.black_market_stock where card_id is not null"
    );
  const discover = (shiny = false, offset = 0) =>
    one("select public.get_card_discovery($1,$2,1,$3) v", lr, offset, shiny);
  const balance = () =>
    one(
      "select karas_balance v from public.user_profiles where user_id=$1",
      owner
    );
  const lr = await card("Original");
  const original = await copy(lr),
    common = await copy(lr),
    third = await copy(lr);
  const shiny = await copy(lr, true),
    extra = await copy(lr, true);
  const ssrCard = await card("Unrelated", "SSR");
  const ssr = await copy(ssrCard);
  await login(owner);
  const evolved = await one(
    "select public.evolve_lr_card($1::uuid[])->>'instanceId' v",
    [original, common, third]
  );
  assert.ok(evolved);
  assert.deepEqual(await stock(), []);
  const normal = await copy(lr);
  // Admin recovery keeps the evolved copy and both badges. Simulate a
  // second held copy, plus a player, without changing the discard fixture.
  await db.exec("begin");
  await query(
    `insert into public.black_market_stock(card_instance_id,source_user_id,card_id,rarity,is_shiny,is_evolved)
      select id,user_id,card_id,rarity,is_shiny,is_evolved from public.user_cards where id=any($1::uuid[])`,
    [evolved, normal]
  );
  await query("select public.black_market_detach_copies($1::uuid[])", [
    evolved,
    normal
  ]);
  await query(
    "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'LR')",
    buyer,
    lr
  );
  await query(
    `insert into public.black_market_stock(card_instance_id,source_user_id,card_id,rarity,is_shiny,is_evolved)
     values ($1,$2,$3,'SSR',true,false)`,
    randomUUID(),
    owner,
    ssrCard
  );
  await db.exec("set role authenticated");
  const legacy = await one(
    "select public.get_card_discovery($1,0,1,false) v",
    ssrCard
  );
  assert.deepEqual(legacy.blackMarketReserve, {
    copies: 1,
    firstLrCopy: false,
    hasInfinity: true
  });
  const mixed = await discover();
  assert.equal(mixed.ownerCount, 1);
  assert.deepEqual(
    mixed.owners.map(o => o.id),
    [buyer]
  );
  assert.deepEqual(mixed.blackMarketReserve, {
    copies: 2,
    firstLrCopy: true,
    hasInfinity: true
  });
  const next = await discover(false, 1);
  assert.deepEqual(next.owners, []);
  assert.deepEqual(next.blackMarketReserve, mixed.blackMarketReserve);
  assert.equal((await discover(true)).blackMarketReserve, null);
  await db.exec("rollback");
  const before = await balance();
  await db.exec("set role authenticated");
  await assert.rejects(
    query(
      "insert into public.black_market_stock(card_instance_id) values($1)",
      extra
    ),
    /permission denied/
  );
  await one("select public.discard_collection_card($1) v", evolved);
  await db.exec("reset role");
  assert.deepEqual(await stock(), [
    { id: original, shiny: false, infinity: false, badge: "mint" }
  ]);
  assert.equal(
    await one("select public.auction_first_lr_copy_source($1) v", evolved),
    null
  );
  assert.equal(
    await balance(),
    before + (await one("select public.card_destruction_value('LR') v"))
  );
  await assert.rejects(
    one("select public.discard_collection_card($1) v", evolved),
    /CARD_NOT_OWNED/
  );
  await one("select public.discard_regular_pack_card($1) v", extra);
  await one("select public.discard_collection_cards($1::uuid[]) v", [
    shiny,
    normal,
    ssr
  ]);
  const recovered = await stock();
  assert.equal(recovered.length, 3);
  assert.deepEqual(
    recovered.find(x => x.id === extra),
    { id: extra, shiny: true, infinity: false, badge: null }
  );
  assert.deepEqual(
    recovered.find(x => x.id === shiny),
    { id: shiny, shiny: true, infinity: false, badge: "mint" }
  );
  const reserveOnly = await discover(true);
  assert.deepEqual(reserveOnly.owners, []);
  assert.equal(reserveOnly.ownerCount, 0);
  assert.deepEqual(reserveOnly.blackMarketReserve, {
    copies: 2,
    firstLrCopy: true,
    hasInfinity: false
  });
  assert.deepEqual((await discover()).blackMarketReserve, {
    copies: 1,
    firstLrCopy: true,
    hasInfinity: false
  });
  const discarded = await copy(lr, true);
  await db.query("delete from public.user_cards where id=$1", [discarded]);
  assert.equal((await stock()).length, 3);
  const second = await card("ShinyInfinity");
  const ids = [
    await copy(second, true),
    await copy(second, true),
    await copy(second, true)
  ];
  const inf = await one(
    "select public.evolve_lr_card($1::uuid[])->>'instanceId' v",
    ids
  );
  assert.equal((await stock()).length, 3);
  await db.exec("begin");
  await one("select public.discard_collection_selection($1::uuid[]) v", [inf]);
  assert.equal((await stock()).length, 4);
  await db.exec("rollback");
  assert.equal((await stock()).length, 3);
  await one("select public.discard_collection_selection($1::uuid[]) v", [inf]);
  assert.deepEqual(
    (await stock()).find(x => x.id === ids[0]),
    { id: ids[0], shiny: true, infinity: false, badge: "mint" }
  );
  // A prior sale leaves an empty stock row with the same primary key.
  await db.query(
    "update public.black_market_stock set card_id=null,rarity=null,is_shiny=null,is_evolved=null where card_instance_id=$1",
    [original]
  );
  await query(
    "insert into public.user_cards(id,user_id,card_id,rarity) values ($1,$2,$3,'LR')",
    original,
    buyer,
    lr
  );
  await login(buyer);
  const sold = await discover();
  assert.equal(sold.blackMarketReserve, null);
  assert.equal(sold.owners[0].id, buyer);
  assert.equal(sold.owners[0].firstLrCopy, true);
  await one("select public.discard_collection_card($1) v", original);
  assert.equal((await stock()).length, 4);
  assert.equal(
    await one(
      "select source_user_id v from public.black_market_stock where card_instance_id=$1",
      original
    ),
    buyer
  );
  await login(owner);
  for (const isShiny of [false, true]) {
    const duplicates = await Promise.all([
      copy(lr, isShiny),
      copy(lr, isShiny),
      copy(lr, isShiny)
    ]);
    const infinity = await one(
      "select public.evolve_lr_card($1::uuid[])->>'instanceId' v",
      duplicates
    );
    await one("select public.discard_collection_card($1) v", infinity);
    const after = await stock();
    assert.equal(after.length, isShiny ? 5 : 4);
    if (isShiny)
      assert.deepEqual(
        after.find(x => x.id === infinity),
        { id: infinity, shiny: true, infinity: false, badge: null }
      );
  }
});

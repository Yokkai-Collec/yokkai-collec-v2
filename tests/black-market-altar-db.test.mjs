import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("the altar exchanges three eligible copies atomically, even in overtime", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const one = async (sql, ...params) =>
    (await db.query(sql, params)).rows[0]?.v;
  const me = randomUUID(),
    other = randomUUID();
  await one(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"AltarUser"}'),($2,'{"pseudo":"AltarOther"}')`,
    me,
    other
  );
  await one("select set_config('request.jwt.claim.sub',$1,false)", me);
  const card = (name, tier = "LR", event = false) =>
    one(
      `insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
    values ($1,$1,'ANIME/MANGA','Altar',$2,'https://example.test/a','test',$3) returning id v`,
      name,
      tier,
      event
    );
  const copy = (id, user = me, shiny = false) =>
    one(
      `insert into public.user_cards(user_id,card_id,rarity,is_shiny)
    select $1,id,rarete_base,$3 from public.cards where id=$2 returning id v`,
      user,
      id,
      shiny
    );
  const list = (tier = "LR") =>
    one("select public.list_black_market_sacrifices($1) v", tier);
  const draw = ids =>
    one("select public.sacrifice_black_market_cards($1::uuid[]) v", ids);
  const balance = () =>
    one(
      "select karas_balance v from public.user_profiles where user_id=$1",
      me
    );
  const count = () =>
    one("select count(*)::int v from public.user_cards where user_id=$1", me);
  const lr = await card("Original"),
    ssr = await card("Other", "SSR");
  const first = await copy(lr),
    shiny = await copy(lr, me, true),
    foreign = await copy(lr, other);
  const a = await copy(lr),
    b = await copy(lr),
    c = await copy(lr),
    common = await copy(ssr);
  const before = await count(),
    funds = await balance();
  await assert.rejects(list(), /BLACK_MARKET_NOT_OPEN/);
  await assert.rejects(draw([a, b, c]), /BLACK_MARKET_NOT_OPEN/);
  await one("update public.black_market_config set enabled=true");
  await one(
    "insert into public.black_market_editions(opening_day) values (current_date-2)"
  );
  assert.equal(
    await one(
      "select public.black_market_altar_open(starts_at) v from public.black_market_editions"
    ),
    true
  );
  assert.equal(
    await one(
      "select public.black_market_altar_open(ends_at) v from public.black_market_editions"
    ),
    false
  );
  const stock = await one(
    "insert into public.black_market_stock(card_instance_id,source_user_id,card_id,rarity,is_shiny,is_evolved) values(gen_random_uuid(),$1,$2,'LR',false,false) returning card_instance_id v",
    other,
    lr
  );
  await one(
    `insert into public.auctions(black_market_stock_id,starting_price,current_price,duration_minutes,ends_at,is_black_market,card_snapshot,black_market_day)
    values($1,1000,1000,720,now()+interval '10 minutes',true,public.black_market_card_snapshot($1,$2,'LR',false,false),current_date-2)`,
    stock,
    lr
  );
  const history = () => one("select public.get_my_black_market_sacrifices() v");
  const restored = await one(
    "select public.restore_black_market_deal($1::uuid[]) v",
    [a, foreign, shiny, common]
  );
  assert.deepEqual(
    new Set(restored.map(c => c.instanceId)),
    new Set([a, shiny, common])
  );
  assert.equal(restored.find(c => c.instanceId === a).copies, 5);
  await one("update public.user_cards set is_locked=true where id=$1", a);
  assert.deepEqual(
    await one("select public.restore_black_market_deal($1::uuid[]) v", [a]),
    []
  );
  await one("update public.user_cards set is_locked=false where id=$1", a);
  assert.ok(!(await one("select public.get_black_market_timing() v")).auctions);
  const grouped = (await list()).cards;
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].copies, 5);
  assert.deepEqual(
    new Set(grouped[0].instances.map(c => c.instanceId)),
    new Set([a, b, c, first, shiny])
  );
  assert.equal(
    grouped[0].instances.find(i => i.instanceId === first).firstLrCopy,
    "mint"
  );
  assert.ok(grouped[0].instances.find(i => i.instanceId === shiny).shiny);
  assert.ok(
    grouped[0].instances.slice(0, 3).every(i => !i.shiny && !i.firstLrCopy)
  );
  for (const ids of [
    [a, b],
    [a, b, c, common],
    [a, a, b],
    [a, b, null],
    [[a, b, c]],
    [a, b, foreign],
    [a, b, common]
  ]) {
    await assert.rejects(draw(ids), /ALTAR_INVALID/);
  }
  await one("update public.user_cards set is_locked=true where id=$1", a);
  await assert.rejects(draw([a, b, c]), /ALTAR_INVALID/);
  await one("update public.user_cards set is_locked=false where id=$1", a);
  await one(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    me,
    other
  );
  const checkBlocked = async (sql, ...params) => {
    await db.exec("begin");
    try {
      if (sql.includes("trade_offers"))
        await one(
          "select set_config('request.jwt.claim.sub',$1,true)",
          params[0]
        );
      await one(sql, ...params);
      await one("select set_config('request.jwt.claim.sub',$1,true)", me);
      assert.ok(
        !(await list()).cards[0].instances.some(i => i.instanceId === a)
      );
      await assert.rejects(draw([a, b, c]), /ALTAR_INVALID/);
    } finally {
      await db.exec("rollback");
    }
  };
  await checkBlocked(
    "insert into public.trade_offers(from_user,to_user,offered_card_ids) values($1,$2,array[$3::uuid])",
    me,
    other,
    a
  );
  await checkBlocked(
    "insert into public.trade_offers(from_user,to_user,requested_card_ids) values($1,$2,array[$3::uuid])",
    other,
    me,
    a
  );
  await checkBlocked(
    "insert into public.auctions(card_instance_id,seller_id,starting_price,current_price,duration_minutes,ends_at) values($1,$2,1000,1000,720,now()+interval '12 hours')",
    a,
    me
  );
  await one(
    "update public.user_profiles set featured_card_ids=array[$1::uuid], banner_card_id=$3 where user_id=$2",
    a,
    me,
    lr
  );
  assert.ok((await list()).cards[0].instances.some(i => i.instanceId === a));
  await card("Original (Blackout)");
  await card("Event", "LR", true);
  await assert.rejects(draw([a, b, c]), /ALTAR_NO_REWARD/);
  assert.equal(await count(), before);
  const prize = await card("Prize");
  assert.deepEqual(await history(), []);
  const result = await draw([a, b, c]);
  assert.equal(result.isNew, true);
  assert.deepEqual(
    (await history())[0].offerings.map(i => i.instanceId),
    [a, b, c]
  );
  assert.deepEqual((await history())[0].reward, result);
  assert.deepEqual(
    await one(
      "select featured_card_ids v from public.user_profiles where user_id=$1",
      me
    ),
    []
  );
  assert.equal(result.id, prize);
  assert.equal(result.rarity, "LR");
  assert.equal(await count(), before - 2);
  assert.equal(
    await one(
      "select card_id v from public.user_cards where user_id=$1 and id=$2",
      me,
      result.instanceId
    ),
    prize
  );
  await assert.rejects(draw([a, b, c]), /ALTAR_INVALID/);
  assert.equal((await history()).length, 1);
  await one("select set_config('request.jwt.claim.sub',$1,false)", other);
  assert.deepEqual(await history(), []);
  await one("select set_config('request.jwt.claim.sub',$1,false)", me);
  await db.exec("set role authenticated");
  await assert.rejects(
    one("select count(*) v from public.black_market_sacrifices"),
    /permission denied/
  );
  await db.exec("reset role");

  // A previously sold #1 can return to custody. Shiny LRs with and without a badge also return exactly once.
  const secondShiny = await copy(lr, me, true);
  await one(
    "insert into public.black_market_stock(card_instance_id,source_user_id) values($1,$2)",
    first,
    other
  );
  const recovered = () =>
    one(
      "select jsonb_agg(jsonb_build_array(card_instance_id,is_shiny,is_evolved,public.auction_first_lr_copy_source(card_instance_id))) v from public.black_market_stock where source_user_id=$1 and card_id is not null",
      me
    );
  await draw([first, shiny, secondShiny]);
  const audit = await one(
    "select metadata v from public.admin_audit_logs where action='black_market.recover' and metadata->>'reason'='altar_sacrifice'"
  );
  assert.equal(audit.lr, 3);
  assert.deepEqual(audit.cardIds.sort(), [first, shiny, secondShiny].sort());
  assert.equal(
    await one(
      "select banner_card_id v from public.user_profiles where user_id=$1",
      me
    ),
    null
  );
  assert.equal(
    await one(
      "select count(*)::int v from public.admin_audit_logs where action='black_market.recover' and metadata->>'reason'='altar_sacrifice'"
    ),
    1
  );
  assert.deepEqual(
    new Set((await recovered()).map(row => JSON.stringify(row))),
    new Set(
      [
        [first, false, false, "mint"],
        [shiny, true, false, "mint"],
        [secondShiny, true, false, null]
      ].map(row => JSON.stringify(row))
    )
  );
  assert.equal((await history())[0].offerings[0].firstLrCopy, "mint");
  const evolving = await card("Evolving", "LR", true);
  const evolved = await one(
    "select public.evolve_lr_card($1::uuid[])->>'instanceId' v",
    [await copy(evolving), await copy(evolving), await copy(evolving)]
  );
  assert.ok(
    (await list()).cards.find(group => group.id === evolving).instances[0]
      .isEvolved
  );
  const shinyEvolved = await one(
    "select public.evolve_lr_card($1::uuid[])->>'instanceId' v",
    [
      await copy(lr, me, true),
      await copy(lr, me, true),
      await copy(lr, me, true)
    ]
  );
  await draw([evolved, shinyEvolved, await copy(lr)]);
  assert.deepEqual(
    (await recovered()).find(row => row[0] === shinyEvolved),
    [shinyEvolved, true, true, null]
  );
  assert.deepEqual(
    (await recovered()).find(row => row[0] === evolved),
    [evolved, false, true, "mint"]
  );
  const prize2 = await card("Prize SSR", "SSR");
  await copy(prize2);
  const ids2 = [common, await copy(ssr), await copy(ssr, me, true)];
  await assert.rejects(
    one("select public.sacrifice_black_market_cards($1::uuid[],true) v", ids2),
    /ALTAR_LAST_COPY/
  );
  const result2 = await draw(ids2);
  assert.equal(result2.id, prize2);
  assert.equal((await recovered()).length, 5); // No ordinary LR or Shiny SSR enters the reserve.
  assert.equal(result2.shiny, false);
  assert.equal(result2.isNew, false);
  assert.equal((await history())[0].reward.isNew, false);
  assert.equal(await balance(), funds);
  const playerCard = await card("Fresh", "SSR");
  await one(
    "update public.cards set categorie='GAME',franchise='Other license' where id=$1",
    playerCard
  );
  await copy(playerCard);
  for (let i = 0; i < 12; i++) await copy(prize2);
  assert.equal((await list("SSR")).total, 2);
  for (let i = 0; i < 13; i++) await copy(await card("ZZZ" + i, "SSR"));
  const byTier = await list("SSR");
  assert.equal(byTier.cards.length, 12);
  assert.equal(byTier.total, 15);
  assert.equal(byTier.hasMore, true);
  assert.deepEqual(byTier.categories, ["ANIME/MANGA", "GAME"]);
  const byCategory = await one(
    "select public.list_black_market_sacrifices('SSR','','0','GAME','Other license') v"
  );
  assert.equal(byCategory.total, 1);
  assert.deepEqual(byCategory.licenses, ["Other license"]);
  assert.equal(byCategory.cards[0].id, playerCard);
  const duplicates = await one(
    "select public.list_black_market_sacrifices('SSR','',0,'','','copies',true) v"
  );
  assert.equal(duplicates.total, 1);
  assert.equal(duplicates.cards.length, 1);
  assert.equal(duplicates.cards[0].instances.length, 14);
  const tail = await one(
    "select public.list_black_market_sacrifices('SSR','',12) v"
  );
  assert.equal(tail.hasMore, false);
  assert.equal(
    new Set([...byTier.cards, ...tail.cards].map(c => c.id)).size,
    15
  );
  assert.equal(duplicates.hasMore, false);
  assert.ok(duplicates.cards.every(c => c.id === prize2 && c.copies === 14));
  assert.equal(
    (
      await one(
        "select public.list_black_market_sacrifices('SSR','',0,'','','name') v"
      )
    ).cards[0].id,
    playerCard
  );
  assert.equal(
    (
      await one(
        "select public.list_black_market_sacrifices('SSR','',0,'','','oldest') v"
      )
    ).cards[0].id,
    prize2
  );
  await one(
    "select public.sacrifice_black_market_cards($1::uuid[],true) v",
    duplicates.cards[0].instances.slice(0, 3).map(c => c.instanceId)
  );
  await one(
    "update public.auctions set ends_at=now()-interval '1 second' where black_market_stock_id=$1",
    stock
  );
  await assert.rejects(list(), /BLACK_MARKET_NOT_OPEN/);
  assert.equal((await history()).length, 5);
});

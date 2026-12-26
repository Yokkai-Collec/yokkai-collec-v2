import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("the awarded copy keeps its Mystery edition through resale and trade", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const query = async (sql, ...args) => (await db.query(sql, args)).rows;
  const users = await query(`insert into auth.users(id,raw_user_meta_data)
    select gen_random_uuid(),jsonb_build_object('pseudo','Mystery'||n)
    from generate_series(1,112) n returning id`);
  const [{ id: winner }, { id: buyer }, { id: friend }] = users;
  const call = async (player, sql, ...args) => {
    await query("select set_config('request.jwt.claim.sub',$1,false)", player);
    await db.exec("set role authenticated");
    try {
      if (sql.startsWith("get_mystery_special_editions"))
        return await query("select * from public." + sql, ...args);
      return (await query("select public." + sql + " result", ...args))[0]
        .result;
    } finally {
      await db.exec("reset role");
    }
  };
  await query(
    "update public.user_profiles set karas_balance=10000 where user_id=$1",
    buyer
  );
  await query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    buyer,
    friend
  );
  await db.exec(`insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('edition','Edition','ANIME/MANGA','Series','SSR','https://example.test/card.png','test')`);
  async function close(count, day, choiceId) {
    const [{ id }] = await query(
      `insert into public.auctions(is_mystery,mystery_day,starting_price,current_price,duration_minutes,ends_at,buyer_id)
      values(true,$1,50,2000,900,($1::date + time '11:00') at time zone 'Europe/Paris',$2) returning id`,
      day,
      winner
    );
    await query(
      `insert into public.bids(auction_id,bidder_id,amount)
      select $1,player,50+10*n from unnest($2::uuid[]) with ordinality as b(player,n)`,
      id,
      [...users.slice(0, count).map(u => u.id), winner]
    );
    if (choiceId) {
      await query(
        `insert into public.mystery_v2_rounds(auction_id,edition,misses,category,license)
         values($1,'classic',0,'ANIME/MANGA','Series')`,
        id
      );
      // Force the SSR branch so the same card can be compared across editions.
      await db.exec("select setseed(0.5)");
    }
    await db.exec("select public.settle_expired_auctions()");
    if (choiceId) {
      const [{ options }] = await query(
        "select options from public.mystery_v2_rounds where auction_id=$1",
        id
      );
      await call(
        winner,
        "choose_mystery_card($1,$2)",
        id,
        options.findIndex(card => card.id === choiceId)
      );
    }
    return (
      await query(
        "select card_instance_id as copy,card_snapshot as card from public.auctions where id=$1",
        id
      )
    )[0];
  }
  const ordinary = await close(99, "2024-01-01");
  const legacy = await close(100, "2023-12-31");
  assert.ok(legacy.copy);
  assert.equal(legacy.card.mysteryEdition, undefined);
  await db.exec(`insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('second','Second','ANIME/MANGA','Series','SSR','https://example.test/second.png','test')`);
  const special = await close(112, "2024-01-02", ordinary.card.id);
  const threshold = await close(100, "2024-01-03", ordinary.card.id);
  assert.equal(threshold.card.mysteryEdition.participants, 100);
  assert.equal(ordinary.card.id, special.card.id);
  assert.ok(ordinary.copy);
  assert.equal(ordinary.card.mysteryEdition, undefined);
  assert.equal(special.card.mysteryEdition.participants, 112);
  assert.equal(
    new Date(special.card.mysteryEdition.closedAt).toISOString(),
    "2024-01-02T10:00:00.000Z"
  );
  await db.exec("set role authenticated");
  await assert.rejects(
    db.exec("update public.mystery_special_editions set participants=500"),
    /permission denied/
  );
  await db.exec("reset role");
  const certificate = (player, id) =>
    call(player, "get_mystery_certificate($1)", id);
  assert.equal(await certificate(friend, ordinary.copy), null);
  assert.equal(await certificate(friend, legacy.copy), null);
  const original = await certificate(friend, special.copy);
  assert.equal(original.firstOwner, "Mystery1");
  assert.equal(original.serial, 1);
  assert.equal(original.copies, 2);
  assert.equal(original.participants, 112);
  assert.equal(
    Date.parse(original.date),
    Date.parse(special.card.mysteryEdition.closedAt)
  );
  assert.equal((await certificate(winner, threshold.copy)).serial, 2);
  const check = async owner => {
    assert.deepEqual(await certificate(owner, special.copy), original);
    const [{ user_id }] = await query(
      "select user_id from public.user_cards where id=$1",
      special.copy
    );
    assert.equal(user_id, owner);
    const row = await call(owner, "get_mystery_special_editions($1::uuid[])", [
      ordinary.copy,
      special.copy
    ]);
    assert.deepEqual(row, [
      {
        id: special.copy,
        ...special.card.mysteryEdition,
        closedAt: new Date(special.card.mysteryEdition.closedAt)
      }
    ]);
  };
  await check(winner);
  const sale = await call(winner, "create_auction($1,10,15)", special.copy);
  const [listing] = await call(
    buyer,
    "get_mystery_special_editions($1::uuid[],true)",
    [sale]
  );
  assert.equal(listing.id, sale);
  assert.equal(listing.participants, 112);
  await call(buyer, "place_bid($1,20)", sale);
  await query("update public.auctions set ends_at=now() where id=$1", sale);
  await db.exec("select public.settle_expired_auctions()");
  await check(buyer);
  const [{ id: other }] = await query(
    "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,$3) returning id",
    friend,
    special.card.id,
    special.card.rarity
  );
  const offer = await call(
    buyer,
    "create_trade_offer($1,array[$2]::uuid[],0,array[$3]::uuid[])",
    friend,
    special.copy,
    other
  );
  await call(friend, "respond_trade_offer($1,'accept')", offer);
  await check(friend);

  // The earlier edition was traded, the later one is listed first in the
  // recipe. Neither the last acquisition date nor input order should win.
  await query(
    "update public.user_cards set user_id=$1 where id=$2",
    friend,
    threshold.copy
  );
  const extra = await query(
    "insert into public.user_cards(user_id,card_id,rarity) select $1,$2,'SSR' from generate_series(1,3) returning id",
    friend,
    special.card.id
  );
  const result = await call(friend, "evolve_ssr_card($1::uuid[])", [
    threshold.copy,
    ...extra.map(c => c.id),
    special.copy
  ]);
  assert.equal(result.isEvolved, true);
  assert.equal(await certificate(friend, special.copy), null);
  assert.deepEqual(await certificate(buyer, result.instanceId), {
    ...original,
    copies: 1
  });
  const origin = {
    closedAt: new Date(special.card.mysteryEdition.closedAt),
    participants: 112
  };
  // The sale survives even though the traded original was consumed by Infinity.
  assert.deepEqual(
    await call(buyer, "get_mystery_special_editions($1::uuid[],true)", [sale]),
    [{ id: sale, ...origin }]
  );
  assert.deepEqual(
    await call(friend, "get_mystery_special_editions($1::uuid[])", [
      result.instanceId
    ]),
    [{ id: result.instanceId, ...origin }]
  );
  const resale = await call(
    friend,
    "create_auction($1,10,15)",
    result.instanceId
  );
  assert.deepEqual(
    await call(buyer, "get_mystery_special_editions($1::uuid[],true)", [
      resale
    ]),
    [{ id: resale, ...origin }]
  );
  await call(buyer, "place_bid($1,20)", resale);
  await query("update public.auctions set ends_at=now() where id=$1", resale);
  await db.exec("select public.settle_expired_auctions()");
  const [snapshot] = await query(
    "select card_snapshot->'mysteryEdition' as origin from public.auctions where id=$1",
    resale
  );
  assert.equal(snapshot.origin.participants, 112);
  assert.equal(Date.parse(snapshot.origin.closedAt), origin.closedAt.getTime());
  const swap = await call(
    buyer,
    "create_trade_offer($1,array[$2]::uuid[],0,'{}'::uuid[],10)",
    friend,
    result.instanceId
  );
  await call(friend, "respond_trade_offer($1,'accept')", swap);
  assert.deepEqual(
    await query(
      "select user_id from public.user_cards where id=$1",
      result.instanceId
    ),
    [{ user_id: friend }]
  );
  assert.deepEqual(
    await call(friend, "get_mystery_special_editions($1::uuid[])", [
      result.instanceId
    ]),
    [{ id: result.instanceId, ...origin }]
  );

  const [{ id: lr }] =
    await query(`insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
    values('editionLR','Edition LR','ANIME/MANGA','LR','https://example.test/card.png','test') returning id`);
  for (const [shiny, count] of [
    [false, 0],
    [true, 1],
    [false, 3]
  ]) {
    const copies = await query(
      "insert into public.user_cards(user_id,card_id,rarity,is_shiny) select $1,$2,'LR',$3 from generate_series(1,3) returning id",
      winner,
      lr,
      shiny
    );
    for (let i = 0; i < count; i++)
      await query(
        "insert into public.mystery_special_editions(card_instance_id,auction_id,closed_at,participants,card_id) values($1,gen_random_uuid(),$2,$3,$4)",
        copies[i].id,
        new Date(Date.UTC(2026, 1, 3 - i)),
        120 + i,
        lr
      );
    const evolved = await call(
      winner,
      "evolve_lr_card($1::uuid[])",
      copies.map(c => c.id)
    );
    assert.equal(evolved.isEvolved, true);
    assert.equal(evolved.shiny, shiny);
    const issue = await certificate(friend, evolved.instanceId);
    if (!count) assert.equal(issue, null);
    else {
      assert.equal(issue.participants, 119 + count);
      assert.equal(issue.serial, count === 1 ? 1 : 4);
      assert.equal(issue.copies, count === 1 ? 1 : 2);
    }
    assert.deepEqual(
      await call(winner, "get_mystery_special_editions($1::uuid[])", [
        evolved.instanceId
      ]),
      count
        ? [
            {
              id: evolved.instanceId,
              closedAt: new Date(Date.UTC(2026, 1, 4 - count)),
              participants: 119 + count
            }
          ]
        : []
    );
  }
  await query(
    "insert into public.account_deletion_log(user_id) values($1)",
    winner
  );
  assert.deepEqual(await certificate(friend, result.instanceId), {
    ...original,
    copies: 1,
    firstOwner: null
  });
});

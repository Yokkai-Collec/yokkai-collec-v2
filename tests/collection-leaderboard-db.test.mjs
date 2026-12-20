import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const id = n => `96000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

async function fixture(t, franchise = null, options = {}) {
  const { db } = await replayMigrations(options);
  t.after(() => db.close());
  for (let n = 1; n <= 8; n++)
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [
        id(n),
        JSON.stringify({ pseudo: `Collector${n}`, secret: "Never return me" })
      ]
    );
  const cards = {};
  for (const [n, rarity] of ["C", "R", "SR", "SSR", "LR", "LR"].entries()) {
    cards[n] = (
      await db.query(
        "insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source,franchise) values($1,$1,'ANIME/MANGA',$2,'https://example.test/card.png','test',$3) returning id",
        [`leaderboard-${n}`, rarity, franchise]
      )
    ).rows[0].id;
  }
  const give = async (owner, card, count = 1, shiny = false, evolved = false) =>
    db.query(
      `insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved)
     select $1,id,rarete_base,$3,$4 from public.cards cross join generate_series(1,$5) where id=$2 returning id`,
      [id(owner), cards[card], shiny, evolved, count]
    );
  const rank = async (owner = 1, offset = 0, limit = 20) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id(owner)
    ]);
    await db.exec("set role authenticated");
    try {
      return (
        await db.query(
          "select public.get_collection_leaderboard($1,$2) value",
          [offset, limit]
        )
      ).rows[0].value;
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }
  };
  return { db, give, rank };
}

test("rollout reprices cached Shiny Infinity and a pending transfer without touching inventories", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261220214533_diamond_collection_score.sql";
  const { db, give, rank } = await fixture(t, null, {
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  await give(1, 4, 1, true, true);
  const moved = (await give(2, 4, 1, true, true)).rows[0].id;
  await give(2, 4, 1, false, true);
  await db.exec("select public.fold_collection_score_changes()");
  assert.equal((await rank(1)).mine.score, 18000);
  await db.query("update public.user_cards set user_id=$1 where id=$2", [
    id(3),
    moved
  ]);
  await db.exec(readFileSync(new URL(migration, directory), "utf8"));
  const verify = async () => {
    const data = await rank(4);
    assert.deepEqual(
      data.entries.map(e => [e.userId, e.score, e.position]),
      [
        [id(1), 180000, 1],
        [id(3), 180000, 1],
        [id(2), 18000, 3]
      ]
    );
    assert.equal((await rank(1)).mine.breakdown[0].variant, "shiny_infinity");
    assert.equal((await rank(2)).mine.breakdown[0].variant, "infinity");
  };
  await verify();
  await db.exec("select public.fold_collection_score_changes()");
  await verify();
});

test("Shiny Infinity LR scores 180k and only a non-Shiny copy enables Diamond, live and cached", async t => {
  const { db, give, rank } = await fixture(t, "Fusion");
  await db.exec("select public.refresh_catalogue_links_cache()");
  const copies = (await give(1, 4, 3, true)).rows.map(r => r.id);
  const fold = () => db.exec("select public.fold_collection_score_changes()");
  const verify = async (expected, hybrids, normal = 0) => {
    const data = await rank(1);
    const mine = data.mine;
    assert.equal(mine.score, expected);
    assert.equal(
      (await rank(2)).entries.find(e => e.userId === id(1)).score,
      expected
    );
    assert.equal(
      mine.breakdown.find(r => r.variant === "shiny_infinity")?.copies ?? 0,
      hybrids
    );
    assert.equal(data.cardCounts[id(1)].lr, hybrids + normal);
    if (hybrids) {
      assert.equal(data.cardCounts[id(1)].shiny, hybrids);
      assert.equal(data.cardCounts[id(1)].infinity, hybrids + normal);
      assert.equal(mine.shinyVariants, 1);
      assert.equal(mine.infinityVariants, normal ? 2 : 1);
    }
  };
  await fold();
  await verify(70000, 0, 3);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    id(1)
  ]);
  await db.exec("set role authenticated");
  await db.query("select public.evolve_lr_card($1::uuid[])", [copies]);
  await db.exec("reset role");
  await verify(180000, 1);
  await fold();
  await verify(180000, 1);
  const normal = (await give(1, 4, 1, false, true)).rows[0].id;
  await verify(198000, 1, 1);
  const duplicates = await give(1, 4, 6, true, true);
  await verify(342000, 7, 1);
  await fold();
  await verify(342000, 7, 1);
  await db.query("delete from public.user_cards where id=any($1::uuid[])", [
    duplicates.rows.map(r => r.id)
  ]);
  await verify(198000, 1, 1);
  for (const n of [0, 1, 2, 3, 5]) await give(1, n);
  await fold();
  await db.query(
    `insert into public.binder_prestige(user_id,binder_key,stage,first_card,master_card)
   select $1,l.binder_key,3,l.card_id,l.card_id from public.catalogue_binder_links l join public.cards c on c.id=l.card_id
   where c.source_id='leaderboard-4' and l.counts_for_completion limit 1`,
    [id(1)]
  );
  const mine = (await rank(1)).mine;
  assert.equal(mine.diamondCount, 1);
  const base = 180000 + 5000 + 1000 + 100 + 25 + 5;
  assert.equal(mine.score, base + 18000 + 30000);
  await db.query("delete from public.user_cards where id=$1", [normal]);
  for (const cached of [false, true]) {
    if (cached) await fold();
    const onlyShiny = (await rank(1)).mine;
    assert.equal(onlyShiny.diamondCount, 0);
    assert.equal(onlyShiny.score, base);
  }
  await db.query(
    "update public.user_cards set is_evolved=false where user_id=$1 and rarity='LR' and is_shiny",
    [id(1)]
  );
  const plainShiny = (await rank(1)).mine;
  assert.equal(plainShiny.diamondCount, 0);
  assert.equal(plainShiny.score, base - 180000 + 50000);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and rarity='LR' and is_shiny",
    [id(1)]
  );
  await give(1, 4);
  assert.equal((await rank(1)).mine.score, base + 5000 + 30000);
});

test("Diamond is a live owner bonus, once per card, before ranking and outside duplicate scoring", async t => {
  const { db, give, rank } = await fixture(t, "RankTest");
  await db.exec(`select public.refresh_catalogue_links_cache();`);
  const copies = [];
  for (let n = 0; n < 6; n++)
    copies.push((await give(1, n, 1, false, n === 4)).rows[0].id);
  await give(2, 5, 1, true);
  const fold = () => db.exec("select public.fold_collection_score_changes()");
  const verify = async (count, position) => {
    const data = await rank();
    assert.equal(data.diamondPoints, 30000);
    assert.equal(data.mine.diamondCount, count);
    assert.equal(
      data.mine.score,
      data.mine.breakdown.reduce((sum, r) => sum + r.points, 0) + 30000 * count
    );
    assert.equal(data.mine.position, position);
    const other = await rank(2);
    assert.equal(other.mine.diamondCount, 0);
    const entry = other.entries.find(e => e.userId === id(1));
    assert.equal(entry.score, data.mine.score);
    assert.equal(entry.position, position);
    assert.equal(entry.diamondCount, count);
    assert.equal(other.entries.find(e => e.userId === id(2)).diamondCount, 0);
    assert.equal(
      data.entries.find(e => e.userId === id(1)).diamondCount,
      count
    );
    assert.ok(!("breakdown" in entry) && !("masterCard" in entry));
    return data.mine.score;
  };
  await fold();
  await db.query(
    `insert into public.binder_prestige(user_id,binder_key,stage,first_card)
   select $1,l.binder_key,1,l.card_id from public.catalogue_binder_links l join public.cards c on c.id=l.card_id
   where c.source_id='leaderboard-4' and l.counts_for_completion limit 1`,
    [id(1)]
  );
  const before = await verify(0, 2);
  await db.query("update public.binder_prestige set stage=3 where user_id=$1", [
    id(1)
  ]);
  await verify(0, 2);
  await db.query(
    "update public.binder_prestige set master_card=first_card where user_id=$1",
    [id(1)]
  );
  assert.equal(await verify(1, 1), before + 30000);
  await give(1, 4, 3);
  await verify(1, 1);
  await fold();
  await verify(1, 1);
  await db.query("delete from public.user_cards where id=$1", [copies[0]]);
  await verify(0, 2);
  await fold();
  await verify(0, 2);
  await give(1, 0);
  await verify(1, 1);
  await fold();
  await db.exec(
    "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values ('test','new','New','ANIME/MANGA','RankTest','C','')"
  );
  await verify(0, 2);
  await db.exec("select public.refresh_catalogue_links_cache()");
  await verify(0, 2);
});

test("collection scoring values every rarity, separates Infinity from natural Shiny, and caps identical duplicates", async t => {
  const { db, give, rank } = await fixture(t);
  for (let card = 0; card < 5; card++) await give(1, card);
  await give(1, 3, 1, true, true);
  await give(1, 4, 1, false, true);
  await give(1, 4, 1, true, false);
  let data = await rank();
  assert.equal(data.mine.score, 80130);
  assert.equal(data.mine.uniqueVariants, 8);
  assert.equal(data.mine.infinityVariants, 2);
  assert.equal(data.mine.shinyVariants, 1);
  assert.deepEqual(
    data.mine.breakdown.map(r => [r.rarity, r.variant, r.points]),
    [
      ["LR", "shiny", 50000],
      ["LR", "infinity", 18000],
      ["SSR", "infinity", 6000],
      ["LR", "standard", 5000],
      ["SSR", "standard", 1000],
      ["SR", "standard", 100],
      ["R", "standard", 25],
      ["C", "standard", 5]
    ]
  );
  await give(1, 4, 4);
  data = await rank();
  assert.equal(data.mine.score, 84130);
  assert.equal(
    data.mine.breakdown.find(r => r.rarity === "LR" && r.variant === "standard")
      .duplicatePoints,
    4000
  );
  await give(1, 4, 25);
  assert.equal((await rank()).mine.score, data.mine.score);
  // SSR's old shiny-only storage also denotes Infinity, without a second bonus.
  await give(2, 3, 1, true, false);
  await give(2, 3, 1, true, true);
  const legacy = (await rank(2)).mine;
  assert.equal(legacy.score, 7200);
  assert.equal(legacy.uniqueVariants, 1);
  assert.equal(legacy.shinyVariants, 0);
  // Locked copies and metadata never inflate score or change eligibility.
  await db.query(
    "update public.user_cards set is_locked=true where user_id=$1",
    [id(1)]
  );
  assert.equal((await rank()).mine.score, data.mine.score);
});

test("diversity beats duplicate farming, ties share ranks, and transferred or deleted cards move points immediately", async t => {
  const { db, give, rank } = await fixture(t);
  const owned = (await give(1, 4, 5)).rows;
  await give(2, 4);
  await give(2, 5);
  await give(3, 4);
  await give(3, 5);
  let data = await rank();
  assert.deepEqual(
    data.entries.map(r => [r.pseudo, r.score, r.position]),
    [
      ["Collector2", 10000, 1],
      ["Collector3", 10000, 1],
      ["Collector1", 9000, 3]
    ]
  );
  assert.equal(data.mine.position, 3);
  await db.query("update public.user_cards set user_id=$1 where id=$2", [
    id(4),
    owned[0].id
  ]);
  assert.equal((await rank()).mine.score, 8000);
  assert.equal((await rank(4)).mine.score, 5000);
  await db.query("delete from public.user_cards where user_id=$1", [id(1)]);
  data = await rank();
  assert.equal(data.mine.score, 0);
  assert.equal(data.mine.position, null);
  assert.equal(
    data.entries.some(e => e.userId === id(1)),
    false
  );
});

test("private, blocked, banned and deleted accounts stay protected, and API grants and pagination are bounded", async t => {
  const { db, give, rank } = await fixture(t);
  for (let owner = 1; owner <= 6; owner++) await give(owner, 4);
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [id(2)]
  );
  await db.query(
    "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2),($3,$1)",
    [id(1), id(3), id(4)]
  );
  // Bootstrap mirrors older Auth versions without this optional column.
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  await db.query(
    "update auth.users set banned_until=now()+interval '1 day' where id=$1",
    [id(5)]
  );
  await db.query(
    "insert into public.account_deletion_log(user_id) values($1)",
    [id(6)]
  );
  const data = await rank();
  assert.equal(data.rankedPlayers, 3);
  assert.equal(data.total, 1);
  assert.deepEqual(
    data.entries.map(r => r.userId),
    [id(1)]
  );
  assert.equal(JSON.stringify(data).includes("Never return me"), false);
  assert.equal(JSON.stringify(data).includes("cardId"), false);
  assert.equal(JSON.stringify(data).includes("email"), false);
  const privateResult = await rank(2);
  assert.equal(privateResult.mine.isPublic, false);
  assert.equal(privateResult.mine.score, 5000);
  assert.equal(privateResult.mine.position, null);
  assert.equal(
    privateResult.entries.some(e => e.userId === id(2)),
    false
  );
  const page = await rank(2, 1, 1);
  assert.equal(page.entries.length, 1);
  assert.equal(page.offset, 1);
  assert.equal(page.limit, 1);
  assert.equal((await rank(2, -50, 99999)).limit, 50);
  assert.equal((await rank(2, -50, -1)).offset, 0);
  assert.equal((await rank(2, 99999999)).offset, 1000000);
  await assert.rejects(rank(5), /ACCOUNT_BANNED/);
  await assert.rejects(rank(6), /PROFILE_MISSING/);
  await assert.rejects(
    db.query("select public.get_collection_leaderboard()"),
    /AUTH_REQUIRED/
  );
  for (const role of ["anon", "service_role"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(
      db.query("select public.get_collection_leaderboard()"),
      /permission denied/
    );
    await db.exec("reset role");
  }
});

test("evolution consolidates actual holdings and preserves the 5 SSR / 3 LR fusion premium", async t => {
  const { db, give, rank } = await fixture(t);
  const lr = (await give(1, 4, 3)).rows.map(r => r.id);
  const ssr = (await give(2, 3, 5)).rows.map(r => r.id);
  assert.equal((await rank(1)).mine.score, 7000);
  assert.equal((await rank(2)).mine.score, 1800);
  for (const [owner, fn, copies] of [
    [1, "evolve_lr_card", lr],
    [2, "evolve_ssr_card", ssr]
  ]) {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      id(owner)
    ]);
    await db.exec("set role authenticated");
    await db.query(`select public.${fn}($1::uuid[])`, [copies]);
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub','',false)");
  }
  assert.equal((await rank(1)).mine.score, 18000);
  assert.equal((await rank(2)).mine.score, 6000);
});

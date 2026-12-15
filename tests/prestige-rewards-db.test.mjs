import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const directory = new URL("../supabase/migrations/", import.meta.url);
const categoriesRollout = "20261215230000_category_completion_rewards.sql";
const rollout = "20261215231000_prestige_karas.sql";
const a = "ac100000-0000-4000-8000-000000000001";
const b = "ac100000-0000-4000-8000-000000000002";
const c = "ac100000-0000-4000-8000-000000000003";
async function fixture(t, before = rollout) {
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(n => n.endsWith(".sql") && n < before)
      .sort()
  });
  t.after(() => db.close());
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  for (const [user, pseudo] of [
    [a, "EarlyBird"],
    [b, "NewPlayer"],
    [c, "BlockedPlayer"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [user, JSON.stringify({ pseudo })]
    );
  }
  await db.query("update auth.users set banned_until='infinity' where id=$1", [
    c
  ]);
  return db;
}

test("Manga aliases share payments only with the same player's earned Anime/Manga tier", async t => {
  const db = await fixture(t, categoriesRollout);
  const login = id =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const list = async () =>
    (
      await db.query("select public.get_achievement_catalogue() items")
    ).rows[0].items
      .filter(
        x =>
          x.family === "completionist" && x.conditionCategory === "ANIME/MANGA"
      )
      .sort((x, y) => x.conditionValue - y.conditionValue);
  const claim = async id =>
    (await db.query("select public.claim_catalogue_achievement($1) item", [id]))
      .rows[0].item.reward;
  const balance = async () =>
    (
      await db.query(
        "select karas_balance k from public.user_profiles where user_id=auth.uid()"
      )
    ).rows[0].k;
  // Isolate the four-card category from the event cards seeded by migrations.
  await db.exec(`update public.cards set categorie='SEED' where categorie='ANIME/MANGA';
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'manga',i::text,'Example '||i,'ANIME/MANGA','Example','C','' from generate_series(1,4) i;
    insert into public.achievement_catalogue
      (id,titre,description,condition_type,condition_value,condition_categorie,karas_reward,family_key,section)
    select 'completionist-'||md5(cat)||'-'||t,'Old','Old','catalog_cards_collected_category_percent',
      t,cat,250,'completionist','collection'
    from unnest(array['MANGA','MANGA / ANIME']) cat cross join unnest(array[25,50,100]) t;`);
  const give = (id, first, last) =>
    db.query(
      `insert into public.user_cards(user_id,card_id,rarity)
      select $1,id,rarete_base from public.cards where source='manga' and source_id::int between $2 and $3`,
      [id, first, last]
    );
  for (const id of [a, b]) {
    await login(id);
    await give(id, 1, 1);
    await list();
  }
  await db.exec(`insert into public.user_catalogue_achievements(user_id,achievement_id,completed_at,claimed_at)
    values ('${a}','completionist-'||md5('MANGA / ANIME')||'-25',now(),now()),
           ('${a}','completionist-'||md5('MANGA')||'-100',now(),now()),
           ('${b}','completionist-'||md5('MANGA')||'-25',now(),null),
           ('${b}','completionist-'||md5('MANGA / ANIME')||'-50',now(),now());
    insert into public.user_legacy_specialist_categories(user_id,category) values ('${a}','MANGA');
    insert into public.user_catalogue_achievements(user_id,achievement_id,completed_at,claimed_at)
      values ('${a}','specialiste',now(),now());`);
  await login(a);
  const start = await balance();
  await db.exec(readFileSync(new URL(categoriesRollout, directory), "utf8"));
  const first = await list();
  assert.ok(first[0].claimedAt);
  assert.equal(first[3].completedAt, null);
  const titleCount = async () =>
    (
      await db.query(
        "select count(*)::int n from public.player_title_unlocks where user_id=auth.uid() and title_id='full_category_'||md5('ANIME/MANGA')"
      )
    ).rows[0].n;
  assert.equal(await titleCount(), 0);
  await assert.rejects(claim(first[0].id), /ALREADY_CLAIMED/);
  assert.equal(await balance(), start);
  await give(a, 2, 4);
  const all = await list();
  assert.equal(all.length, 4);
  assert.ok(all[1].claimedAt);
  assert.ok(all[3].claimedAt);
  assert.equal(await titleCount(), 1);
  await assert.rejects(claim(all[1].id), /ALREADY_CLAIMED/);
  await assert.rejects(claim(all[3].id), /ALREADY_CLAIMED/);
  assert.equal(await claim(all[2].id), 120);
  assert.equal(await balance(), start + 120);
  await login(b);
  const before = await balance();
  await give(b, 2, 2);
  const other = await list();
  assert.equal(other[0].claimedAt, null);
  assert.ok(other[1].claimedAt);
  assert.equal(await claim(other[0].id), 20);
  await assert.rejects(claim(other[0].id), /ALREADY_CLAIMED/);
  await assert.rejects(claim(other[1].id), /ALREADY_CLAIMED/);
  assert.equal(await balance(), before + 20);
});

test("V5.1 settles one historic binder, closes the others, keeps later upgrades and new completions payable once", async t => {
  const db = await fixture(t);
  const balance = async id =>
    (
      await db.query(
        "select karas_balance as k from public.user_profiles where user_id=$1",
        [id]
      )
    ).rows[0].k;
  const titles = async id =>
    (
      await db.query(
        "select title_id from public.player_title_unlocks where user_id=$1",
        [id]
      )
    ).rows.map(r => r.title_id);
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values
    ('test','a','A','SERIE','Alpha','LR',''),('test','b','B','SERIE','Alpha','SSR',''),
    ('test','c','C','SERIE','Beta','SSR',''),('test','d','D','SERIE','Gamma','LR',''),
    ('test','e','E','SERIE','Extra','C','');
    select public.refresh_catalogue_links_cache();`);
  const keys = Object.fromEntries(
    (
      await db.query(
        "select display_name,binder_key from public.catalogue_binder_links where display_name in ('Alpha','Beta','Gamma')"
      )
    ).rows.map(r => [r.display_name, r.binder_key])
  );
  const ids = Object.fromEntries(
    (
      await db.query(
        "select source_id,id from public.cards where source='test'"
      )
    ).rows.map(r => [r.source_id, r.id])
  );
  const give = async (id, card, ev = false, sh = false) =>
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny) select $1,id,rarete_base,$3,$4 from public.cards where id=$2",
      [id, ids[card], ev, sh]
    );
  await give(a, "a", false, true);
  await give(a, "b");
  await give(a, "c", false, true);
  await give(a, "c");
  await give(a, "e");
  await give(c, "d");
  const old = await balance(a),
    banned = await balance(c),
    fresh = await balance(b);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  assert.equal(await balance(a), old + 2500);
  assert.equal(await balance(c), banned);
  assert.ok((await titles(a)).includes("prestige_pioneer"));
  assert.ok(!(await titles(c)).includes("prestige_pioneer"));
  const receipts = async id =>
    (
      await db.query(
        "select binder_key,stage,amount from public.binder_prestige_rewards where user_id=$1 order by stage,amount",
        [id]
      )
    ).rows;
  assert.deepEqual(await receipts(a), [
    { binder_key: keys.Alpha, stage: 1, amount: 0 },
    { binder_key: keys.Beta, stage: 1, amount: 1000 },
    { binder_key: keys.Beta, stage: 3, amount: 1500 }
  ]);
  const advance = async (key, level, id = null) =>
    (
      await db.query("select public.advance_binder_prestige($1,$2,$3) state", [
        key,
        level,
        id
      ])
    ).rows[0].state;
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select * from public.binder_prestige_rewards"),
    { code: "42501" }
  );
  await advance(keys.Beta, 1, ids.c);
  await advance(keys.Beta, 3);
  const alpha = await advance(keys.Alpha, 1, ids.a);
  assert.deepEqual(alpha.karas, [850, 900, 1050]);
  assert.deepEqual(alpha.settled, { 1: 0 });
  await assert.rejects(advance(keys.Alpha, 2), /PRESTIGE_NOT_READY/);
  await db.exec("reset role");
  assert.equal(await balance(a), old + 2500);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2",
    [a, ids.a]
  );
  await advance(keys.Alpha, 2);
  assert.equal(await balance(a), old + 3400);
  await db.query(
    "update public.user_cards set is_shiny=true where user_id=$1 and card_id=$2",
    [a, ids.b]
  );
  await advance(keys.Alpha, 3);
  assert.equal(await balance(a), old + 4450);
  await assert.rejects(advance(keys.Alpha, 3), /PRESTIGE_NOT_READY/);
  await give(b, "a");
  await give(b, "a");
  assert.equal(await balance(b), fresh);
  await give(b, "b");
  assert.equal(await balance(b), fresh + 850);
  await give(b, "d");
  assert.equal(await balance(b), fresh + 1900);
  await db.query(
    "delete from public.user_cards where user_id=$1 and card_id=$2",
    [b, ids.d]
  );
  await give(b, "d");
  assert.equal(await balance(b), fresh + 1900);
  assert.ok(!(await titles(b)).includes("prestige_pioneer"));
  assert.equal((await receipts(b)).length, 2);
  const prices = (
    await db.query(
      "select public.prestige_karas($1,5,5,0,false) bp,public.prestige_karas('other',925,8,41,false) op,public.prestige_karas('other',1747,1,0,false) conan",
      [
        "source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0"
      ]
    )
  ).rows[0];
  assert.deepEqual(prices, {
    bp: [2000, 0, 3000],
    op: [5400, 5950, 6650],
    conan: [7200, 0, 10800]
  });
  // A large LR-only licence had paid 40% before the first SSR was added.
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'test','more-'||i,'Extra '||i,'SERIE','Gamma','C','' from generate_series(1,800) i;
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('test','new-ssr','New SSR','SERIE','Gamma','SSR','');
    select public.refresh_catalogue_links_cache();`);
  await db.query(
    "update public.binder_prestige_rewards set amount=7200 where user_id=$1 and binder_key=$2 and stage=1",
    [b, keys.Gamma]
  );
  const { progress } = (
    await db.query("select public.binder_prestige_progress($1,$2) progress", [
      b,
      keys.Gamma
    ])
  ).rows[0];
  assert.deepEqual(progress.karas, [5400, 5950, 4850]);
  assert.equal(
    progress.settled[1] + progress.karas[1] + progress.karas[2],
    18000
  );
});

test("category tiers follow size, preserve claims, suppress empty tiers and award one permanent category title", async t => {
  const db = await fixture(t);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  const expected = [
    [75795, 1500, 4500, 9000, 15000],
    [3870, 875, 2625, 5250, 8750],
    [1485, 650, 1950, 3900, 6500],
    [638, 500, 1500, 3000, 5000],
    [521, 450, 1350, 2700, 4500],
    [340, 375, 1125, 2250, 3750],
    [286, 350, 1050, 2100, 3500],
    [245, 325, 975, 1950, 3250],
    [210, 300, 900, 1800, 3000],
    [187, 275, 825, 1650, 2750],
    [143, 250, 750, 1500, 2500],
    [100, 200, 600, 1200, 2000],
    [70, 175, 525, 1050, 1750],
    [59, 150, 450, 900, 1500],
    [50, 150, 450, 900, 1500],
    [33, 125, 375, 750, 1250],
    [20, 100, 300, 600, 1000],
    [1, 0, 0, 0, 100],
    // Generic empty catalogue boundary, independent of the 18 categories.
    [0, 0, 0, 0, 0]
  ];
  for (const [size, ...amounts] of expected) {
    assert.deepEqual(
      (
        await db.query(
          "select public.category_karas($1,k) v from unnest(array[25,50,75,100]) k",
          [size]
        )
      ).rows.map(r => r.v),
      amounts
    );
  }
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
 values('test','m','M','MEME','Tiny','LR','');select public.refresh_catalogue_links_cache();`);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  const credit = async () =>
    (
      await db.query(
        "select karas_balance k from public.user_profiles where user_id=$1",
        [b]
      )
    ).rows[0].k;
  const initial = await credit();
  const list = async () =>
    (
      await db.query("select public.get_achievement_catalogue() items")
    ).rows[0].items.filter(
      x => x.family === "completionist" && x.conditionCategory === "MEME"
    );
  const claim = async id =>
    (await db.query("select public.claim_catalogue_achievement($1) item", [id]))
      .rows[0].item.reward;
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='test'",
    [b]
  );
  assert.equal(
    await credit(),
    initial,
    "category and binder have the exact same card set"
  );
  const items = await list();
  assert.deepEqual(
    items.map(x => [x.conditionValue, x.karasReward]),
    [[100, 100]]
  );
  await assert.rejects(
    db.query("select public.claim_achievement('specialiste')"),
    /ACHIEVEMENT_LOCKED/
  );
  assert.equal(await claim(items[0].id), 100);
  await assert.rejects(claim(items[0].id), /ALREADY_CLAIMED/);
  const title = async () =>
    (
      await db.query(
        "select count(*)::int n from public.player_title_unlocks where user_id=$1 and title_id='full_category_'||md5('MEME')",
        [b]
      )
    ).rows[0].n;
  assert.equal(await title(), 1);
  await db.exec(
    `insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) select 'test','more-'||i,'Other '||i,'MEME','More','C','' from generate_series(1,19)i`
  );
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='test' and source_id like 'more-%'",
    [b]
  );
  const grown = await list();
  assert.deepEqual(
    grown
      .sort((a, b) => a.conditionValue - b.conditionValue)
      .map(x => x.karasReward),
    [100, 300, 600, 1000]
  );
  assert.equal(await claim(grown[1].id), 300);
  await assert.rejects(claim(items[0].id), /ALREADY_CLAIMED/);
  assert.equal(await credit(), initial + 400);
  assert.equal(await title(), 1);
  await db.query("delete from public.user_cards where user_id=$1", [b]);
  await db.exec("delete from public.cards where source='test'");
  assert.equal((await list()).length, 0);
  await assert.rejects(claim(grown[2].id), /ACHIEVEMENT_LOCKED/);
  assert.equal(await title(), 1);
});

test("the 18 categories have one title and one final reward each, even with legacy aliases", async t => {
  const db = await fixture(t);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  const categories = [
    "ANIME/MANGA",
    "ARTIST",
    "BRAINROT",
    "CHARACTERS",
    "COMICS",
    "DISNEY",
    "DISNEY CHANNEL",
    "ESPORT",
    "FILM",
    "INTERNET PERSONALITY",
    "MANHWA",
    "MEME",
    "NOVEL",
    "SAGA",
    "SERIE",
    "SPORT",
    "VIDEO GAMES",
    "VOCALOID"
  ];
  const aliases = [
    "MANGA",
    "MANGA / ANIME",
    "SERIES",
    "MANWHA",
    "ARTISTE",
    "VIDEO GAME"
  ];
  await db.query(
    `insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
     select 'test',i::text,'Example '||i,category,'Sample','C',''
     from unnest($1::text[]) with ordinality as labels(category,i)`,
    [categories.concat(aliases)]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  const { titles, achievements } = (
    await db.query(
      "select public.get_binder_completion_titles() titles, public.get_achievement_catalogue() achievements"
    )
  ).rows[0];
  assert.deepEqual(
    Object.entries(titles)
      .filter(([id, title]) => id.startsWith("full_category_") && title.active)
      .map(([, title]) => title.name)
      .sort(),
    categories
  );
  assert.deepEqual(
    achievements
      .filter(x => x.family === "completionist" && x.conditionValue === 100)
      .map(x => x.conditionCategory)
      .sort(),
    categories
  );
  const keys = categories.map(
    name => "category_" + name.toLowerCase().replace(/[^a-z0-9]+/g, "_")
  );
  for (const locale of ["en", "fr"]) {
    const { names } = JSON.parse(
      readFileSync(
        new URL(`../messages/${locale}.json`, import.meta.url),
        "utf8"
      )
    ).playerTitles;
    assert.deepEqual(
      Object.keys(names)
        .filter(k => k.startsWith("category_"))
        .sort(),
      [...keys].sort()
    );
    assert.equal(new Set(keys.map(k => names[k])).size, categories.length);
  }
});

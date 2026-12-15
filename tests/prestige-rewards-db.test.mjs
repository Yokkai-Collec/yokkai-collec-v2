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

test("the former single-card MEME claim stays paid but the new title needs the expanded set", async t => {
  const db = await fixture(t, categoriesRollout);
  const login = id =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  const refresh = () => db.query("select public.get_achievement_catalogue()");
  const step = "select 'completionist-'||md5('MEME')||'-100' as id";
  const id = (await db.query(step)).rows[0].id;
  const give = (player, start, end) =>
    db.query(
      `insert into public.user_cards(user_id,card_id,rarity)
     select $1,id,rarete_base from public.cards where source='meme-test' and source_id::int between $2 and $3`,
      [player, start, end]
    );
  const cards = (start, end) =>
    db.query(
      `insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
     select 'meme-test',i::text,'Meme '||i,'MEME','MEME','C','' from generate_series($1::int,$2::int) i`,
      [start, end]
    );
  const claim = () =>
    db.query("select public.claim_catalogue_achievement($1)", [id]);
  const state = async () =>
    (
      await db.query(
        `select p.karas_balance, a.claimed_at,
      (select count(*)::int from public.player_title_unlocks t where t.user_id=p.user_id
        and t.title_id='full_category_'||md5('MEME')) titles
     from public.user_profiles p join public.user_catalogue_achievements a using(user_id)
     where p.user_id=auth.uid() and a.achievement_id=$1`,
        [id]
      )
    ).rows[0];
  await cards(1, 1);
  for (const player of [a, b]) {
    await login(player);
    await give(player, 1, 1);
    await refresh();
    await claim();
  }
  await cards(2, 30);
  await give(b, 2, 30);
  await login(a);
  const original = await state();
  assert.ok(original.claimed_at);
  await db.exec(readFileSync(new URL(categoriesRollout, directory), "utf8"));
  await refresh();
  assert.deepEqual(await state(), original);
  await give(a, 2, 29);
  await give(a, 1, 1);
  await refresh();
  assert.deepEqual(await state(), original);
  await give(a, 30, 30);
  await refresh();
  await refresh();
  await assert.rejects(claim(), /ALREADY_CLAIMED/);
  assert.deepEqual(await state(), { ...original, titles: 1 });
  await login(b);
  assert.equal((await state()).titles, 1);
});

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

test("small binders pay no completion Karas at rollout or on transfer and settle each Infinity tier once", async t => {
  const db = await fixture(t);
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values
    ('tiny','lr','LR','SERIE','Mini','LR',''),('tiny','ssr','SSR','SERIE','Mini','SSR','');
    select public.refresh_catalogue_links_cache();`);
  const { key, card } = (
    await db.query(`select l.binder_key as key,c.id as card
    from public.catalogue_binder_links l join public.cards c on c.id=l.card_id
    where c.source='tiny' and c.source_id='lr'`)
  ).rows[0];
  for (const id of [a, b]) {
    await db.query(
      `insert into public.user_cards(user_id,card_id,rarity,is_evolved)
      select $1,id,rarete_base,$2 and source_id='lr' from public.cards where source='tiny'`,
      [id, id === b]
    );
  }
  const balance = async id =>
    (
      await db.query(
        "select karas_balance as k from public.user_profiles where user_id=$1",
        [id]
      )
    ).rows[0].k;
  const initialA = await balance(a),
    initialB = await balance(b);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  assert.equal(await balance(a), initialA);
  assert.equal(await balance(b), initialB + 300);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  await db.query("select public.advance_binder_prestige($1,1,$2)", [key, card]);
  await db.query("select public.advance_binder_prestige($1,2,null)", [key]);
  assert.equal(await balance(b), initialB + 300);
  await db.query(
    "update public.user_cards set is_evolved=true,is_shiny=true where user_id=$1 and rarity='SSR'",
    [b]
  );
  await db.query("select public.advance_binder_prestige($1,3,null)", [key]);
  assert.equal(await balance(b), initialB + 750);
  await db.query("update auth.users set banned_until=null where id=$1", [c]);
  const initialC = await balance(c);
  await db.query(
    "update public.user_cards set user_id=$1,is_first_owner=false where user_id=$2",
    [c, a]
  );
  assert.equal(await balance(c), initialC);
  const receipt = (
    await db.query(
      "select stage,amount from public.binder_prestige_rewards where user_id=$1 and binder_key=$2",
      [c, key]
    )
  ).rows;
  assert.deepEqual(receipt, [{ stage: 1, amount: 0 }]);
});

test("V5.2 settles one historic binder, closes the others, keeps later upgrades and new completions payable once", async t => {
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
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'test',f||i,f||i,'SERIE',f,'C','' from unnest(array['Alpha','Beta']) f
      cross join generate_series(1,5) i where f='Beta' or i<=4;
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
  // Two six-card binders compete for the launch payment. Gamma has one LR.
  for (let i = 1; i <= 5; i++) {
    if (i <= 4) {
      await give(a, "Alpha" + i);
      await give(b, "Alpha" + i);
    }
    await give(a, "Beta" + i);
  }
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
  assert.equal(await balance(a), old + 2700);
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
    { binder_key: keys.Beta, stage: 1, amount: 1100 },
    { binder_key: keys.Beta, stage: 3, amount: 1600 }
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
  assert.deepEqual(alpha.karas, [850, 950, 1100]);
  assert.deepEqual(alpha.settled, { 1: 0 });
  await assert.rejects(advance(keys.Alpha, 2), /PRESTIGE_NOT_READY/);
  await db.exec("reset role");
  assert.equal(await balance(a), old + 2700);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2",
    [a, ids.a]
  );
  await advance(keys.Alpha, 2);
  assert.equal(await balance(a), old + 3650);
  await db.query(
    "update public.user_cards set is_shiny=true where user_id=$1 and card_id=$2",
    [a, ids.b]
  );
  await advance(keys.Alpha, 3);
  assert.equal(await balance(a), old + 4750);
  await assert.rejects(advance(keys.Alpha, 3), /PRESTIGE_NOT_READY/);
  await give(b, "a");
  await give(b, "a");
  assert.equal(await balance(b), fresh);
  await give(b, "b");
  assert.equal(await balance(b), fresh + 850);
  await give(b, "d");
  assert.equal(await balance(b), fresh + 850);
  await db.query(
    "delete from public.user_cards where user_id=$1 and card_id=$2",
    [b, ids.d]
  );
  await give(b, "d");
  assert.equal(await balance(b), fresh + 850);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  const tiny = await advance(keys.Gamma, 1, ids.d);
  assert.deepEqual(tiny.karas, [0, 0, 500]);
  assert.equal(await balance(b), fresh + 850);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2",
    [b, ids.d]
  );
  await advance(keys.Gamma, 3);
  await assert.rejects(advance(keys.Gamma, 3), /PRESTIGE_NOT_READY/);
  assert.equal(await balance(b), fresh + 1350);
  assert.ok(!(await titles(b)).includes("prestige_pioneer"));
  assert.equal((await receipts(b)).length, 3);
  const prices = (
    await db.query(
      "select public.prestige_karas($1,5,5,0,false) bp,public.prestige_karas('other',925,8,41,false) op,public.prestige_karas('other',1747,1,0,false) conan",
      [
        "source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0"
      ]
    )
  ).rows[0];
  assert.deepEqual(prices, {
    bp: [0, 0, 5000],
    op: [5400, 5950, 6650],
    conan: [7200, 0, 10800]
  });
  const bands =
    await db.query(`select public.prestige_karas('other',n,1,0,false) single,
    public.prestige_karas('other',n,1,case when n>1 then 1 else 0 end,false) mixed
    from generate_series(1,5) n order by n`);
  assert.deepEqual(
    bands.rows.map(r => r.single),
    [
      [0, 0, 500],
      [0, 0, 750],
      [0, 0, 1000],
      [0, 0, 1250],
      [0, 0, 1500]
    ]
  );
  assert.deepEqual(
    bands.rows.map(r => r.mixed),
    [
      [0, 0, 500],
      [0, 300, 450],
      [0, 400, 600],
      [0, 500, 750],
      [0, 600, 900]
    ]
  );
  const gta = await db.query(
    "select public.prestige_karas($1,2,2,0,false) amounts",
    ["source:59d61dbef3d493da2c5fdea6030ca6265a62cf356a6ddabd5d7c621700c84dad"]
  );
  assert.deepEqual(gta.rows[0].amounts, [0, 0, 2500]);
  // A large LR-only licence had paid 40% before the first SSR was added.
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'test','more-'||i,'Extra '||i,'SERIE','Gamma','C','' from generate_series(1,800) i;
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('test','new-ssr','New SSR','SERIE','Gamma','SSR','');
    select public.refresh_catalogue_links_cache();`);
  await db.query(
    "insert into public.binder_prestige_rewards(user_id,binder_key,stage,amount) values ($1,$2,1,7200)",
    [a, keys.Gamma]
  );
  const { progress } = (
    await db.query("select public.binder_prestige_progress($1,$2) progress", [
      a,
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

test("48h holds cover launch, transfers, early resale, replacement, category claims and offline payment", async t => {
  const db = await fixture(t);
  const one = async (q, params = []) => (await db.query(q, params)).rows[0];
  const balance = async () =>
    (
      await one(
        "select karas_balance k from public.user_profiles where user_id=$1",
        [b]
      )
    ).k;
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'hold',i::text,'Example '||i,'HOLDCAT',case when i<=6 then 'Hold' else 'Spare' end,
      (case i when 1 then 'LR' when 2 then 'SSR' else 'C' end)::public.card_rarity,''
    from generate_series(1,8) i;
    select public.refresh_catalogue_links_cache();`);
  const { key, card } = await one(
    "select binder_key key,card_id card from public.catalogue_binder_links l join public.cards c on l.card_id=c.id where c.source='hold' and c.source_id='1'"
  );
  const grant = (owner, start, end) =>
    db.query(
      `insert into public.user_cards(user_id,card_id,rarity)
     select $1,id,rarete_base from public.cards where source='hold' and source_id::int between $2 and $3`,
      [owner, start, end]
    );
  await grant(b, 1, 2);
  await grant(a, 3, 6);
  const move = (from, to, n) =>
    db.query(
      `update public.user_cards u set user_id=$2,date_obtention=clock_timestamp(),is_first_owner=false
    from public.cards c where u.card_id=c.id and c.source='hold' and c.source_id=$3 and u.user_id=$1
    returning u.karas_eligible_at between now()+interval '47 hours 59 minutes' and clock_timestamp()+interval '48 hours' valid`,
      [from, to, String(n)]
    );
  for (let i = 3; i <= 6; i++)
    assert.equal((await move(a, b, i)).rows[0].valid, true);
  const original = await balance();
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  const state = async () =>
    (await one("select public.binder_prestige_progress($1,$2) s", [b, key])).s;
  const run = () => db.query("select public.process_pending_prestige_karas()");
  const forceCheck = () =>
    db.query(
      "update public.binder_prestige_rewards set pending_until=now() where user_id=$1 and pending_until is not null",
      [b]
    );
  assert.equal(await balance(), original);
  assert.equal((await state()).pending[1], 850);
  assert.deepEqual((await state()).settled, {});
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  await db.query("select public.advance_binder_prestige($1,1,$2)", [key, card]);
  assert.equal((await state()).stage, 1);
  const items = async () =>
    (await one("select public.get_achievement_catalogue() items")).items.filter(
      x => x.conditionCategory === "HOLDCAT" && x.family === "completionist"
    );
  const levels = await items();
  const level = n => levels.find(x => x.conditionValue === n);
  assert.equal(level(25).karasEligibleAt, null);
  assert.ok(Date.parse(level(50).karasEligibleAt));
  assert.ok(Date.parse(level(75).karasEligibleAt));
  const claim = n =>
    db.query("select public.claim_catalogue_achievement($1)", [level(n).id]);
  await assert.rejects(claim(50), /KARAS_PENDING/);
  await assert.rejects(claim(75), /KARAS_PENDING/);
  await assert.rejects(
    db.query("select public.claim_achievement('specialiste')"),
    /KARAS_PENDING/
  );
  await move(b, a, 6);
  await forceCheck();
  await run();
  assert.equal((await state()).eligibleAt[0], "infinity");
  assert.equal(await balance(), original);
  assert.equal(
    (await items()).find(x => x.conditionValue === 75).karasEligibleAt,
    "infinity"
  );
  await db.query(
    "update public.user_cards set karas_eligible_at=now()-interval '1 second' where user_id=$1 and karas_eligible_at is not null",
    [b]
  );
  await run();
  await assert.rejects(claim(75), /KARAS_PENDING/);
  await move(a, b, 6);
  await run();
  assert.equal(await balance(), original, "a return starts another 48 hours");
  await grant(b, 6, 6);
  await db.query("select set_config('request.jwt.claim.sub','',false)");
  await run();
  await run();
  assert.equal(
    await balance(),
    original + 850,
    "mature duplicate permits exactly one offline payout"
  );
  assert.deepEqual((await state()).settled, { 1: 850 });
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  await claim(50);
  await claim(75);
  await assert.rejects(claim(75), /ALREADY_CLAIMED/);
  assert.equal(await balance(), original + 850 + 120 + 240);
  // New completion after launch. No separate click is needed to earn stage 1.
  await grant(a, 1, 5);
  await move(b, a, 6);
  const live = await one("select public.binder_prestige_progress($1,$2) s", [
    a,
    key
  ]);
  assert.equal(live.s.pending[1], 850);
  assert.equal(live.s.stage, 0);
  assert.equal(
    (
      await one(
        "select historical from public.binder_prestige_rewards where user_id=$1 and binder_key=$2",
        [a, key]
      )
    ).historical,
    false
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  await db.exec("set role authenticated");
  await assert.rejects(run(), /permission denied/);
  await db.exec("reset role");
  await db.query(
    "update public.user_cards set karas_eligible_at=now() where user_id=$1 and karas_eligible_at is not null",
    [a]
  );
  await db.query(
    "update public.binder_prestige_rewards set pending_until=now() where user_id=$1",
    [a]
  );
  await run();
  assert.equal(
    (await one("select public.binder_prestige_progress($1,$2) s", [a, key])).s
      .settled[1],
    850
  );
  await db.query("delete from public.user_cards where user_id=$1", [a]);
  const earned = (await items()).find(x => x.conditionValue === 75);
  assert.ok(earned.completedAt);
  assert.equal(
    earned.karasEligibleAt,
    null,
    "mature peak survives resale before claim"
  );
});

test("Infinity retains the latest deadline through both evolutions, regular duplicates do not unlock higher tiers", async t => {
  const db = await fixture(t);
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values
    ('fuse','lr','LR','SERIE','Fusion','LR',''),('fuse','ssr','SSR','SERIE','Fusion','SSR','');
    select public.refresh_catalogue_links_cache();`);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  const { key, card } = (
    await db.query(
      "select binder_key key,card_id card from public.catalogue_binder_links l join public.cards c on l.card_id=c.id where c.source='fuse' and c.source_id='lr'"
    )
  ).rows[0];
  const balance = async () =>
    (
      await db.query(
        "select karas_balance k from public.user_profiles where user_id=$1",
        [b]
      )
    ).rows[0].k;
  const original = await balance();
  for (const [rarity, n] of [
    ["lr", 3],
    ["ssr", 5]
  ]) {
    const cards = (
      await db.query(
        `insert into public.user_cards(user_id,card_id,rarity)
      select case when i=1 then $1::uuid else $2::uuid end,id,rarete_base from public.cards cross join generate_series(1,$3::int) i
      where source='fuse' and source_id=$4 returning id`,
        [a, b, n + 1, rarity]
      )
    ).rows.map(x => x.id);
    const deadline = (
      await db.query(
        "update public.user_cards set user_id=$1 where user_id=$2 returning karas_eligible_at::text deadline",
        [b, a]
      )
    ).rows[0].deadline;
    const evolved = (
      await db.query(`select public.evolve_${rarity}_card($1::uuid[]) item`, [
        cards.slice(0, n)
      ])
    ).rows[0].item;
    assert.equal(
      (
        await db.query(
          "select karas_eligible_at::text deadline from public.user_cards where id=$1",
          [evolved.instanceId]
        )
      ).rows[0].deadline,
      deadline
    );
  }
  await db.query("select public.advance_binder_prestige($1,1,$2)", [key, card]);
  await db.query("select public.advance_binder_prestige($1,2,null)", [key]);
  const result = (
    await db.query("select public.advance_binder_prestige($1,3,null) item", [
      key
    ])
  ).rows[0].item;
  assert.deepEqual(result.pending, { 2: 300, 3: 450 });
  assert.equal(result.eligibleAt[0], null);
  assert.equal(await balance(), original);
  for (const [rarity, total] of [
    ["LR", 300],
    ["SSR", 750]
  ]) {
    await db.query(
      "update public.user_cards set karas_eligible_at=now() where user_id=$1 and rarity=$2 and is_evolved",
      [b, rarity]
    );
    await db.exec(
      "update public.binder_prestige_rewards set pending_until=now() where pending_until is not null;select public.process_pending_prestige_karas();select public.process_pending_prestige_karas();"
    );
    assert.equal(await balance(), original + total);
  }
});

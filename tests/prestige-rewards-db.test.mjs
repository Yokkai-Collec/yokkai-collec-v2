import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const directory = new URL("../supabase/migrations/", import.meta.url);
const categoriesRollout = "20261220040900_category_completion_rewards.sql";
const rollout = "20261220041000_prestige_karas.sql";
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

test("launch excludes pending deletions even when Auth, profile and full binder still exist", async t => {
  const db = await fixture(t);
  await db.exec(`
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('pending','1','First','SERIE','Pending','LR','');
    select public.refresh_catalogue_links_cache();
    insert into public.user_cards(user_id,card_id,rarity)
    select p.user_id,c.id,c.rarete_base from public.user_profiles p cross join public.cards c
    where p.user_id in ('${a}','${b}') and c.source='pending';
    select public.begin_account_deletion('${a}');`);
  const state = async id =>
    (
      await db.query(
        `select karas_balance as balance,
          exists(select from public.player_title_unlocks where user_id=$1 and title_id='prestige_pioneer') as pioneer
         from public.user_profiles where user_id=$1`,
        [id]
      )
    ).rows[0];
  const pending = await state(a);
  const active = await state(b);
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  assert.deepEqual(await state(a), {
    balance: pending.balance,
    pioneer: false
  });
  assert.deepEqual(await state(b), {
    balance: active.balance + 150,
    pioneer: true
  });
  assert.deepEqual(
    (await db.query("select user_id from public.binder_prestige_rewards")).rows,
    [{ user_id: b }]
  );
});

test("launch uses live required cards for each title holder while the catalogue cache is stale", async t => {
  const db = await fixture(t);
  await db.exec(`
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    values ('stale','1','First','SERIE','Changing','LR','');
    select public.refresh_catalogue_links_cache();`);
  const give = (player, card) =>
    db.query(
      `insert into public.user_cards(user_id,card_id,rarity,is_evolved)
       select $1,id,rarete_base,rarete_base='LR' from public.cards
       where source='stale' and source_id=$2`,
      [player, card]
    );
  await give(a, "1");
  await give(b, "1");
  await db.exec(`
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url,event_only)
    values ('stale','2','Required','SERIE','Changing','C','',false),
           ('stale','3','Bonus','SERIE','Changing','C','',true);`);
  await give(a, "1");
  await give(b, "2");
  assert.equal(
    (
      await db.query(
        "select version<>built_version as stale from public.catalogue_links_cache_state"
      )
    ).rows[0].stale,
    true
  );
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  const receipts = await db.query(
    "select user_id,stage,amount from public.binder_prestige_rewards order by stage"
  );
  assert.deepEqual(receipts.rows, [{ user_id: b, stage: 1, amount: 300 }]);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query(
      "select public.binder_prestige_progress_for_cards($1,'fake','{}')",
      [a]
    ),
    { code: "42501" }
  );
});

test("small mixed binders move the Master share to Elite and pay only once", async t => {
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
  await assert.rejects(
    db.query("select public.advance_binder_prestige($1,3,null)", [key]),
    /PRESTIGE_NOT_READY/
  );
  assert.equal(await balance(b), initialB + 300);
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

test("Master needs ten distinct required cards and both rarities, even after a catalogue change", async t => {
  const db = await fixture(t);
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url,event_only)
    select 'limit',i::text,'Card '||i,'SERIE','Limit',
      (case when i=1 then 'LR' when i=2 then 'SSR' else 'C' end)::public.card_rarity,'',i=10
    from generate_series(1,10) i;
    select public.refresh_catalogue_links_cache();`);
  const { key, card } = (
    await db.query(
      `select l.binder_key key,c.id card from public.catalogue_binder_links l join public.cards c on c.id=l.card_id where c.source='limit' and c.source_id='1'`
    )
  ).rows[0];
  await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
    select $1,id,rarete_base,source_id='1',source_id='2' from public.cards where source='limit'
    union all select $1::uuid,id,rarete_base,false,false from public.cards where source='limit' and source_id='3'`,
    [a]
  );
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  const paid = async () =>
    (
      await db.query(
        "select stage,amount from public.binder_prestige_rewards where user_id=$1 order by stage",
        [a]
      )
    ).rows;
  assert.deepEqual(await paid(), [
    { stage: 1, amount: 950 },
    { stage: 2, amount: 2150 }
  ]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  await db.query("select public.advance_binder_prestige($1,1,$2)", [key, card]);
  const elite = (
    await db.query("select public.advance_binder_prestige($1,2,null) state", [
      key
    ])
  ).rows[0].state;
  assert.equal(elite.total, 9);
  assert.equal(elite.maxStage, 2);
  assert.equal(elite.ready, false);
  const master = () =>
    db.query("select public.advance_binder_prestige($1,3,null) state", [key]);
  await assert.rejects(master(), /PRESTIGE_NOT_READY/);
  await db.exec(
    "update public.cards set event_only=false where source='limit' and source_id='10'; select public.refresh_catalogue_links_cache()"
  );
  const state = (await master()).rows[0].state;
  assert.equal(state.total, 10);
  assert.equal(state.stage, 3);
  assert.deepEqual(await paid(), [
    { stage: 1, amount: 950 },
    { stage: 2, amount: 2150 },
    { stage: 3, amount: 0 }
  ]);
});

test("Rollout settles one historic binder, closes the others, keeps later upgrades and new completions payable once", async t => {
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
    { binder_key: keys.Beta, stage: 1, amount: 2700 }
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
  await assert.rejects(advance(keys.Beta, 3), /PRESTIGE_NOT_READY/);
  const alpha = await advance(keys.Alpha, 1, ids.a);
  assert.deepEqual(alpha.karas, [850, 2050, 0]);
  assert.deepEqual(alpha.settled, { 1: 0 });
  await assert.rejects(advance(keys.Alpha, 2), /PRESTIGE_NOT_READY/);
  await db.exec("reset role");
  assert.equal(await balance(a), old + 2700);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2",
    [a, ids.a]
  );
  await advance(keys.Alpha, 2);
  assert.equal(await balance(a), old + 4750);
  await db.query(
    "update public.user_cards set is_shiny=true where user_id=$1 and card_id=$2",
    [a, ids.b]
  );
  await assert.rejects(advance(keys.Alpha, 3), /PRESTIGE_NOT_READY/);
  assert.equal(await balance(a), old + 4750);
  await give(b, "a");
  await give(b, "a");
  assert.equal(await balance(b), fresh);
  await give(b, "b");
  assert.equal(await balance(b), fresh + 850);
  await give(b, "d");
  assert.equal(await balance(b), fresh + 1000);
  await db.query(
    "delete from public.user_cards where user_id=$1 and card_id=$2",
    [b, ids.d]
  );
  await give(b, "d");
  assert.equal(await balance(b), fresh + 1000);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  const tiny = await advance(keys.Gamma, 1, ids.d);
  assert.deepEqual(tiny.karas, [150, 0, 0]);
  assert.equal(await balance(b), fresh + 1000);
  await db.query(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2",
    [b, ids.d]
  );
  await assert.rejects(advance(keys.Gamma, 3), /PRESTIGE_NOT_READY/);
  assert.equal(await balance(b), fresh + 1000);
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
  assert.deepEqual(
    (
      await db.query(
        "select public.prestige_karas('other',33,0,4,true) as amounts"
      )
    ).rows[0].amounts,
    [2450, 0, 0]
  );
  assert.deepEqual(prices, {
    bp: [0, 1000, 1500],
    op: [5400, 5950, 6650],
    conan: [18000, 0, 0]
  });
  const bands =
    await db.query(`select public.prestige_karas('other',n,1,0,false) single,
    public.prestige_karas('other',n,1,case when n>1 then 1 else 0 end,false) mixed
    from generate_series(1,5) n order by n`);
  assert.deepEqual(
    bands.rows.map(r => r.single),
    [
      [150, 0, 0],
      [300, 0, 0],
      [450, 0, 0],
      [600, 0, 0],
      [750, 0, 0]
    ]
  );
  assert.deepEqual(
    bands.rows.map(r => r.mixed),
    [
      [150, 0, 0],
      [0, 300, 0],
      [0, 450, 0],
      [0, 600, 0],
      [0, 750, 0]
    ]
  );
  const gta = await db.query(
    "select public.prestige_karas($1,2,2,0,false) amounts",
    ["source:59d61dbef3d493da2c5fdea6030ca6265a62cf356a6ddabd5d7c621700c84dad"]
  );
  assert.deepEqual(gta.rows[0].amounts, [1000, 0, 0]);
  // Group budgets are halved. Only a required LR unlocks the small K-pop exception.
  const groups = [
    [
      "AESPA",
      "source:8c6bf3f361e5d70ae6e2d47abdd8fbc5b2f2741f4a34584a25b2c3a3200b9a44",
      2100
    ],
    [
      "BIGBANG",
      "source:cb1d29fb9044a28db5d398c55620cd84815eac19f8237f9027ac37bd5041471f",
      1600
    ],
    [
      "BLACKPINK",
      "source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0",
      2500
    ],
    [
      "BTS",
      "source:fd18c0649dbfafda037d4a17a1c250274721f3bd3580f808129d96b8b1af7355",
      2500
    ],
    [
      "EXO",
      "source:d5ebd7f996e0a159148726310b29b71b9d1fc15a19e1ce93dd05141dfe8bb562",
      1700
    ],
    [
      "ITZY",
      "source:3c2e65cb894ce6d25fd46258830af90f60d934a55759cab9a928f35654265109",
      1600
    ],
    [
      "LE SSERAFIM",
      "source:cfbd0c2c235f5eb18824a196c86e1c0dbcc10affdc30bb1c0609c95039640d54",
      1700
    ],
    [
      "NEWJEANS",
      "source:e07466837b438afafbe97468ea1f252a09c892b15409e7919caad065da45ff1e",
      2500
    ],
    [
      "STRAY KIDS",
      "source:bb0884c7a0de1a04510d7565fc96744ba66ddb81d597577be5c3ea8f7658c43c",
      2000
    ],
    [
      "TWICE",
      "source:a328ba6b3e02de5abca96dcfb5265dca4d2218569be8bbaf90683efc928f49c2",
      2500
    ]
  ];
  for (const [name, key, total] of groups) {
    const {
      rows: [result]
    } = await db.query(
      `select public.prestige_karas($1,8,1,0,false) amounts, public.binder_prestige_limit(9,1,0,$1) lr_only, public.binder_prestige_limit(9,0,1,$1) ssr_only, public.binder_prestige_limit(9,0,0,$1) neither, public.binder_prestige_limit(10,1,0,$1) standard`,
      [key]
    );
    const { amounts, ...limits } = result;
    assert.deepEqual(
      limits,
      { lr_only: 3, ssr_only: 1, neither: 0, standard: 1 },
      name
    );
    assert.equal(
      amounts.reduce((sum, n) => sum + n, 0),
      total,
      name
    );
    assert.ok(
      amounts.every(n => n > 0),
      name
    );
  }
  // K/DA and the KPOP collection are separate from the individual groups.
  for (const [name, key, size, lr, ssr, amounts] of [
    [
      "AESPA",
      "source:8c6bf3f361e5d70ae6e2d47abdd8fbc5b2f2741f4a34584a25b2c3a3200b9a44",
      5,
      1,
      4,
      [0, 850, 1250]
    ],
    [
      "BIGBANG",
      "source:cb1d29fb9044a28db5d398c55620cd84815eac19f8237f9027ac37bd5041471f",
      4,
      0,
      1,
      [1600, 0, 0]
    ],
    [
      "K/DA",
      "source:4c3e464ec3f0399de58c28a91180a29a1598d12458e1f5f3275317e131490322",
      4,
      0,
      4,
      [1500, 0, 0]
    ],
    [
      "KPOP",
      "source:9d707840b06a30350b0181e6d5b8b7e21bc17618c6de4e08ebb073847ac92eaa",
      132,
      21,
      18,
      [2450, 2650, 3000]
    ],
    ["standard", "other", 6, 1, 0, [2800, 0, 0]]
  ]) {
    const result = await db.query(
      "select public.prestige_karas($1,$2,$3,$4,false) amounts",
      [key, size, lr, ssr]
    );
    assert.deepEqual(result.rows[0].amounts, amounts, name);
  }
  // Preserve earlier receipts when a licence grows into the next tier.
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
    initial + 150,
    "only the former Master share moves to Prestige for a single rarity"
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
  assert.equal(await credit(), initial + 150 + 400);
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

test("traded copies pay immediately once, while completion and Master titles follow actual ownership", async t => {
  const db = await fixture(t);
  const row = async (sql, params = []) => (await db.query(sql, params)).rows[0];
  const login = user =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const profile = async () =>
    (await row("select public.get_profile(null) p")).p;
  const equip = id =>
    db.query(
      "select public.update_profile_appearance_titled('',null,'{}',null,null,null,$1)",
      [id]
    );
  const balance = async () =>
    (
      await row(
        "select karas_balance k from public.user_profiles where user_id=$1",
        [a]
      )
    ).k;
  const notices = async () =>
    (
      await row(
        "select count(*)::int n from public.notifications where user_id=$1 and type='player_title_unlocked'",
        [a]
      )
    ).n;
  await db.exec(readFileSync(new URL(rollout, directory), "utf8"));
  await db.exec(
    readFileSync(
      new URL("20261220041100_live_collection_titles.sql", directory),
      "utf8"
    )
  );
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'live',i::text,'Example '||i,'LIVE',case when i<=10 then 'Live' else 'Elsewhere' end,
      (case when i=1 then 'LR' when i=2 then 'SSR' else 'C' end)::public.card_rarity,''
    from generate_series(1,11) i;
    select public.refresh_catalogue_links_cache();`);
  const { key, card, full, cat } =
    await row(`select binder_key key,card_id card,'full_'||md5(binder_key) as full,'full_category_'||md5('LIVE') cat
    from public.catalogue_binder_links l join public.cards c on l.card_id=c.id where c.source='live' and c.source_id='1'`);
  const master = "master_one_piece";
  await db.query(
    "update public.binder_master_titles set binder_key=$1 where title_id=$2",
    [key, master]
  );
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny) select case when source_id='6' then $2::uuid else $1::uuid end,id,rarete_base,source_id='1',source_id='2' from public.cards where source='live'",
    [a, b]
  );
  const move = (from, to) =>
    db.query(
      "update public.user_cards set user_id=$2,is_first_owner=false,date_obtention=clock_timestamp() where user_id=$1 and card_id=(select id from public.cards where source='live' and source_id='6')",
      [from, to]
    );
  await login(a);
  const initial = await balance();
  await move(b, a);
  const first = (
    await row("select public.binder_prestige_progress($1,$2) p", [a, key])
  ).p;
  assert.ok(first.karas[0] > 0);
  assert.equal(await balance(), initial + first.karas[0]);
  await db.query("select public.advance_binder_prestige($1,1,$2)", [key, card]);
  await db.query("select public.advance_binder_prestige($1,2,null)", [key]);
  await db.query("select public.advance_binder_prestige($1,3,null)", [key]);
  const catalogue = (
    await row("select public.get_achievement_catalogue() items")
  ).items;
  const goal = catalogue.find(
    x => x.conditionCategory === "LIVE" && x.conditionValue === 100
  );
  await db.query("select public.claim_catalogue_achievement($1)", [goal.id]);
  const paid = await balance();
  assert.equal(
    paid,
    initial +
      first.karas[0] +
      first.karas[1] +
      first.karas[2] +
      goal.karasReward
  );
  await equip(master);
  const count = await notices();
  const ids = [full, master, cat];
  let p = await profile();
  for (const id of ids) assert.ok(p.unlockedTitleIds.includes(id));
  assert.equal(p.titleId, master);
  await move(a, b);
  p = await profile();
  assert.equal(p.titleId, "collector");
  assert.equal(p.profileStyle.titleId, "collector");
  for (const id of ids) {
    assert.ok(!p.unlockedTitleIds.includes(id));
    assert.ok(!p.unseenTitleIds.includes(id));
    await assert.rejects(equip(id), /TITLE_NOT_UNLOCKED/);
  }
  await login(b);
  const visitor = (await row("select public.get_profile($1) p", [a])).p;
  assert.equal(visitor.titleId, "collector");
  assert.equal(visitor.profileStyle.titleId, "collector");
  await login(a);
  await move(b, a);
  p = await profile();
  assert.equal(p.titleId, master);
  for (const id of ids) assert.ok(p.unlockedTitleIds.includes(id));
  assert.equal(await notices(), count);
  await assert.rejects(
    db.query("select public.claim_catalogue_achievement($1)", [goal.id]),
    /ALREADY_CLAIMED/
  );
  assert.equal(await balance(), paid);
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='live' and source_id='6'",
    [a]
  );
  await db.query(
    "delete from public.user_cards where id=(select u.id from public.user_cards u join public.cards c on c.id=u.card_id where u.user_id=$1 and c.source='live' and c.source_id='6' limit 1)",
    [a]
  );
  assert.equal((await profile()).titleId, master);
  await db.exec(
    "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values ('live','12','New','LIVE','Live','C',''); select public.refresh_catalogue_links_cache()"
  );
  assert.equal((await profile()).titleId, "collector");
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='live' and source_id='12'",
    [a]
  );
  assert.equal((await profile()).titleId, master);
  assert.equal(await balance(), paid);
  assert.equal(await notices(), count);
});

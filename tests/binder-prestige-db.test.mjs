import test from "node:test";
import assert from "node:assert/strict";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("binder prestige is sequential, exact, scoped and non-transferable", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  const a = "bea07100-0000-4000-8000-000000000001";
  const b = "bea07100-0000-4000-8000-000000000002";
  for (const [id, pseudo] of [
    [a, "PrestigeA"],
    [b, "PrestigeB"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo })]
    );
  }
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values
    ('test','s','S','SERIE','Alpha','SSR',''),('test','t','T','SERIE','Alpha','SSR',''),
    ('test','l','L','SERIE','Alpha','LR','https://i.imgur.com/abcd123.jpg'),('test','c','C','SERIE','Alpha','C',''),
    ('test','l2','L2','SERIE','Alpha','LR',''),
    ('test','solo','Solo','SERIE','Solo','SSR',''),('test','lr','LR','SERIE','No SSR','LR',''),
    ('test','x','X','SERIE','Beta','SSR',''),('test','y','Y','SERIE','Beta','SR','');
    select public.refresh_catalogue_links_cache();`);
  const ids = Object.fromEntries(
    (
      await db.query(
        "select source_id,id from public.cards where source='test'"
      )
    ).rows.map(r => [r.source_id, r.id])
  );
  const login = async id =>
    db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await login(a);
  const albumList = async () =>
    (
      await db.query(
        "select public.get_binder_albums_page(null,'','',false,0,72,false) value"
      )
    ).rows[0].value.items;
  const keys = Object.fromEntries(
    (await albumList()).map(r => [r.license, r.binderKey])
  );
  const page = async (key = keys.Alpha) =>
    (
      await db.query(
        "select public.get_binder_cards_page(null,$1,'','', 'LR',false,0,1,'rarity') value",
        [key]
      )
    ).rows[0].value.prestige;
  const advance = async (stage, card = null, key = keys.Alpha) =>
    (
      await db.query("select public.advance_binder_prestige($1,$2,$3) value", [
        key,
        stage,
        card
      ])
    ).rows[0].value;
  const setMaster = async (card, key = keys.Alpha) =>
    (await db.query("select public.set_master_card($1,$2) value", [key, card]))
      .rows[0].value;
  await db.exec("set role anon");
  await assert.rejects(setMaster(ids.c), { code: "42501" });
  const visible = async (copies, cards) =>
    (
      await db.query("select public.get_visible_card_prestige($1,$2) value", [
        copies,
        cards
      ])
    ).rows[0].value.sort();
  await assert.rejects(visible([], []), { code: "42501" });
  await assert.rejects(advance(1, ids.s), { code: "42501" });
  await db.exec("reset role; set role authenticated");
  await assert.rejects(db.query("select * from public.binder_prestige"), {
    code: "42501"
  });
  await db.exec("reset role");
  await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
    select $1,id,rarete_base,source_id in ('s','solo','x'),source_id in ('s','solo','x','l') from public.cards where source='test' and source_id<>'c'`,
    [a]
  );
  const grant = (id, card) =>
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where id=$2",
      [id, card]
    );
  await grant(a, ids.s);
  const partial = await page();
  assert.equal(partial.owned, 4);
  assert.equal(partial.total, 5);
  assert.equal(partial.ready, false);
  await assert.rejects(advance(1, ids.s), /PRESTIGE_NOT_READY/);
  await grant(a, ids.c);
  const copies = async card =>
    (
      await db.query("select id from public.user_cards where card_id=$1", [
        card
      ])
    ).rows.map(r => r.id);
  const [lr] = await copies(ids.l);
  const ssr = await copies(ids.s);
  await db.exec("set role authenticated");
  await assert.rejects(
    visible([lr], Array(500).fill(ids.s)),
    /INVALID_PRESTIGE_BATCH/
  );
  assert.deepEqual(await visible([lr], [ids.l]), []);
  await assert.rejects(advance(2, ids.t), /PRESTIGE_NOT_READY/);
  await assert.rejects(advance(1, ids.x), /INVALID_PRESTIGE_CARD/);
  const first = await advance(1, ids.c);
  assert.deepEqual(await visible([lr, ...ssr], [ids.l, ids.c]), ["c:" + ids.c]);
  const share = (
    await db.query("select public.create_card_share($1,false) id", [lr])
  ).rows[0].id;
  const shared = async () =>
    (await db.query("select public.get_shared_card($1) value", [share])).rows[0]
      .value;
  await db.exec("reset role; set role anon");
  assert.equal((await shared()).prestige, false);
  await db.exec("reset role; set role authenticated");
  await db.query(
    "select public.get_profile_details($1), public.get_recent_big_pulls(10), public.list_card_shares(10)",
    [a]
  );
  await db.query(
    "select public.list_auctions(),public.list_auctions_page(null,10),public.get_profile_active_auctions($1,null,10),public.browse_auctions_page(p_limit=>10,p_section=>'active',p_sort=>'end')",
    [a]
  );
  assert.equal(first.ssrInfinity, 1);
  assert.equal(first.lrInfinity, 0);
  assert.equal(first.first, ids.c);
  assert.equal(first.ready, false);
  await assert.rejects(advance(1, ids.s), /PRESTIGE_NOT_READY/);
  await assert.rejects(advance(2, ids.s), /PRESTIGE_NOT_READY/);
  await db.exec("reset role");
  await assert.rejects(advance(2), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_evolved=true,is_shiny=false where card_id=$1",
    [ids.l]
  );
  assert.equal((await page()).lrInfinity, 1);
  await assert.rejects(advance(2), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_evolved=true where card_id=$1",
    [ids.l2]
  );
  assert.equal((await page()).lrInfinity, 2);
  await assert.rejects(advance(3), /PRESTIGE_NOT_READY/);
  await assert.rejects(advance(2, ids.l), /INVALID_PRESTIGE_CARD/);
  await assert.rejects(advance(2, ids.c), /INVALID_PRESTIGE_CARD/);
  const second = await advance(2);
  await assert.rejects(setMaster(ids.c), /MASTER_CARD_UNAVAILABLE/);
  assert.equal(second.ssrInfinity, 1);
  assert.equal(second.second, null);
  assert.equal(second.first, ids.c);
  assert.deepEqual(
    await visible([lr, ...ssr], [ids.l, ids.l2, ids.c, ids.t]),
    ["c:" + ids.l, "c:" + ids.l2, "c:" + ids.c, "i:" + lr].sort()
  );
  await db.exec("set role anon");
  assert.equal((await shared()).prestige, true);
  await db.exec("reset role");
  await assert.rejects(advance(3), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_shiny=true where card_id=$1",
    [ids.t]
  );
  assert.equal((await page()).ssrInfinity, 2);
  await assert.rejects(advance(3, ids.t), /INVALID_PRESTIGE_CARD/);
  const master = await advance(3);
  assert.equal(master.stage, 3);
  assert.equal(master.worldRank, 1);
  assert.ok(master.masteredAt);
  await db.exec("set role authenticated");
  await assert.rejects(setMaster(ids.x), /INVALID_MASTER_CARD/);
  await assert.rejects(
    db.query("select public.set_master_card($1,$2,$3)", [
      keys.Alpha,
      ids.c,
      "gold"
    ]),
    { code: "42883" }
  );
  const selectedMaster = await setMaster(ids.l);
  assert.equal(selectedMaster.masterCard.frame, "solstice");
  await assert.rejects(setMaster(ids.l), /MASTER_CARD_UNAVAILABLE/);
  assert.equal(selectedMaster.masterCard.cardId, ids.l);
  assert.equal(selectedMaster.masteredAt, master.masteredAt);
  const shown = await visible([lr], [ids.l]);
  for (const token of ["i:" + lr, "c:" + ids.l]) {
    assert.ok(shown.includes(token));
    assert.equal(shown.find(item => item.token === token)?.frame, "solstice");
  }
  await assert.rejects(setMaster(ids.c), /MASTER_CARD_UNAVAILABLE/);
  await db.exec("reset role");
  assert.deepEqual(
    await visible(ssr, [ids.x]),
    ssr.map(id => "i:" + id).sort()
  );
  await assert.rejects(advance(3), /PRESTIGE_NOT_READY/);
  assert.equal(
    (await albumList()).find(item => item.license === "Alpha").prestigeStage,
    3
  );
  assert.equal(await page(keys["No SSR"]), null);
  await assert.rejects(
    advance(1, ids.lr, keys["No SSR"]),
    /PRESTIGE_NOT_READY/
  );
  await db.query(
    "update public.user_cards set is_evolved=false,is_shiny=false where card_id=$1",
    [ids.x]
  );
  assert.equal((await advance(1, ids.y, keys.Beta)).ready, false);
  await assert.rejects(advance(3, null, keys.Beta), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_evolved=true,is_shiny=true where card_id=$1",
    [ids.x]
  );
  await assert.rejects(advance(2, null, keys.Beta), /PRESTIGE_NOT_READY/);
  assert.equal((await advance(3, null, keys.Beta)).stage, 3);
  await advance(1, ids.solo, keys.Solo);
  assert.equal((await advance(3, null, keys.Solo)).stage, 3);
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    b,
    ids.l
  ]);
  assert.equal((await page()).masterCard.owned, false);
  assert.equal((await page(keys.Solo)).worldRank, 1);
  await grant(b, ids.solo);
  await db.query(
    "update public.user_cards set is_evolved=true,is_shiny=true where user_id=$1 and card_id=$2",
    [b, ids.solo]
  );
  await login(b);
  await advance(1, ids.solo, keys.Solo);
  const runnerUp = await advance(3, null, keys.Solo);
  assert.equal(runnerUp.worldRank, 2);
  assert.equal(runnerUp.masters, 2);
  assert.equal(
    (await setMaster(ids.solo, keys.Solo)).masterCard.frame,
    "solstice"
  );
  assert.equal((await page()).masterCard, undefined);
  assert.deepEqual(await visible([lr], [ids.l]), []);
  assert.equal((await shared()).prestige, false);
  const buyer = await page();
  assert.equal(buyer.stage, 0);
  assert.equal(buyer.first, null);
  assert.equal(buyer.lrInfinity, 1);
  await login(a);
  assert.equal((await page()).stage, 3);
  assert.deepEqual(await visible([lr], [ids.l]), []);
});

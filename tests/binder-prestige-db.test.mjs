import test from "node:test";
import { readFileSync } from "node:fs";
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
    ('test','low','Low','SERIE','No Infinity','SR',''),
    ('test','x','X','SERIE','Beta','SSR',''),('test','y','Y','SERIE','Beta','SR','');
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
    select 'test',f||i,f||i,'SERIE',f,
      (case when f='Solo' and i=1 then 'LR' else 'C' end)::public.card_rarity,''
    from (values ('Alpha',5),('Solo',9),('No SSR',9),('Beta',8)) sizes(f,n)
    cross join lateral generate_series(1,n) i;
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
  const catalog = (
    await db.query(
      "select title_id from public.binder_master_titles order by title_id"
    )
  ).rows.map(r => r.title_id);
  // Canonical Master binders, including Dorohedoro and Record of Ragnarok.
  assert.equal(catalog.length, 451);
  assert.equal(
    (
      await db.query(
        "select title_id from public.binder_master_titles where binder_key=$1",
        ["series:c2f4761b-c4dd-5968-a6c1-9989110ff490"]
      )
    ).rows[0].title_id,
    "master_record_of_ragnarok"
  );
  assert.equal(
    (
      await db.query(
        "select title_id from public.binder_master_titles where binder_key=$1",
        ["series:fd6952cc-79fd-5c8b-a7ac-64535f499749"]
      )
    ).rows[0].title_id,
    "master_dorohedoro"
  );
  const binders = JSON.parse(
    readFileSync(
      new URL("../lib/ui/master-title-binders.json", import.meta.url),
      "utf8"
    )
  );
  assert.deepEqual(catalog.slice().sort(), Object.keys(binders).sort());
  assert.deepEqual(binders.master_dorohedoro, ["Dorohedoro", "animeManga"]);
  assert.deepEqual(binders.master_record_of_ragnarok, [
    "Record of Ragnarok",
    "animeManga"
  ]);
  for (const locale of ["en", "fr"]) {
    const names = JSON.parse(
      readFileSync(
        new URL("../messages/" + locale + ".json", import.meta.url),
        "utf8"
      )
    ).playerTitles.names;
    assert.equal(names.master_dorohedoro, "Le Lézard du Hole");
    assert.equal(names.master_record_of_ragnarok, "Champion du Ragnarök");
    assert.equal(names.master_jujutsu_kaisen, "King of Curse");
    assert.equal(names.master_jujutsu_kaisen_modulo, "The Strongest Sorcerer");
    assert.equal(
      names.master_boruto_naruto_next_generations,
      "The Last Shinobi"
    );
    assert.ok(catalog.every(id => names[id]));
    assert.equal(new Set(catalog.map(id => names[id])).size, catalog.length);
  }
  // The actual group key, rather than a title or a similar display name,
  // enables the exception. A duplicate does not increase the required total.
  const groupKey =
    "source:41f413b7799b96d078d51eba37cac8af83e47c796c9231d464ec105d3e6a24d0";
  const groupProgress = async required =>
    (
      await db.query(
        "select public.binder_prestige_progress_for_cards($1,$2,$3::uuid[]) as p",
        [a, groupKey, required]
      )
    ).rows[0].p;
  const short = await groupProgress([ids.lr, ids.lr, ids.c]);
  assert.equal(short.total, 2);
  assert.equal(short.maxStage, 3);
  assert.equal(short.masterTitleId, "master_blackpink");
  assert.deepEqual(short.karas, [0, 1000, 1500]);
  assert.equal(short.ready, false);
  assert.equal((await groupProgress([ids.s, ids.c])).maxStage, 1);
  assert.equal(await groupProgress([ids.c]), null);
  // Point two real rewards at isolated fixture keys, without importing production cards.
  await db.query(
    "update public.binder_master_titles set binder_key=$1 where title_id='master_one_piece'",
    [keys.Alpha]
  );
  await db.query(
    "update public.binder_master_titles set binder_key=$1 where title_id='master_blackpink'",
    [keys["No SSR"]]
  );
  const notices = async () =>
    (
      await db.query("select public.list_notifications() items")
    ).rows[0].items.filter(n => n.type === "player_title_unlocked");
  const profile = async () =>
    (await db.query("select public.get_profile(null) p")).rows[0].p;
  assert.deepEqual(await notices(), []);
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
  const board = async (key, stage, offset = 0, limit = 10) =>
    (
      await db.query(
        "select public.get_binder_stage_leaderboard($1,$2,$3,$4) value",
        [key, stage, offset, limit]
      )
    ).rows[0].value;
  const setMaster = async (card, key = keys.Alpha) =>
    (await db.query("select public.set_master_card($1,$2) value", [key, card]))
      .rows[0].value;
  await db.exec("set role anon");
  await assert.rejects(board(keys.Alpha, 1), { code: "42501" });
  await assert.rejects(setMaster(ids.c), { code: "42501" });
  const visible = async (copies, cards) =>
    (
      await db.query("select public.get_visible_card_prestige($1,$2) value", [
        copies,
        cards
      ])
    ).rows[0].value.sort();
  const withStage = (tokens, stage) =>
    [...tokens, ...tokens.map(token => ({ token, stage }))].sort();
  await assert.rejects(db.query("select * from public.binder_master_titles"), {
    code: "42501"
  });
  await assert.rejects(visible([], []), { code: "42501" });
  await assert.rejects(advance(1, ids.s), { code: "42501" });
  await db.exec("reset role; set role authenticated");
  await assert.rejects(db.query("select * from public.binder_prestige"), {
    code: "42501"
  });
  await db.exec("reset role");
  await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
    select $1,id,rarete_base,source_id in ('s','solo','x','Solo1'),source_id in ('s','solo','x','l') from public.cards where source='test' and source_id<>'c'`,
    [a]
  );
  const grant = (id, card) =>
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where id=$2",
      [id, card]
    );
  await grant(a, ids.s);
  const partial = await page();
  assert.equal(partial.owned, 9);
  assert.equal(partial.total, 10);
  assert.equal(partial.ready, false);
  await assert.rejects(advance(1, ids.s), /PRESTIGE_NOT_READY/);
  const catalog100 = (
    await db.query("select public.get_binder_completion_titles() titles")
  ).rows[0].titles;
  const full = name =>
    Object.keys(catalog100).find(id => catalog100[id].name === name);
  const completed = ["Alpha", "Beta", "No Infinity", "No SSR", "Solo"]
    .map(full)
    .sort();
  assert.ok(completed.every(id => id?.startsWith("full_")));
  assert.deepEqual(
    (await notices()).map(n => n.titleId).sort(),
    completed.filter(id => id !== full("Alpha"))
  );
  await grant(a, ids.c);
  const completionNotice = (await notices()).find(
    n => n.titleId === full("Alpha")
  );
  assert.equal(completionNotice.titleLicense, "Alpha");
  assert.ok((await profile()).unseenTitleIds.includes(full("Alpha")));
  assert.equal((await profile()).titleId, "collector");
  assert.deepEqual((await notices()).map(n => n.titleId).sort(), completed);
  const copies = async card =>
    (
      await db.query("select id from public.user_cards where card_id=$1", [
        card
      ])
    ).rows.map(r => r.id);
  const [lr] = await copies(ids.l);
  const [otherLr] = await copies(ids.l2);
  const ssr = await copies(ids.s);
  // Pin both copies before upgrading the binder. Visitors see the live
  // owner's frames even when the showcase selection has not changed.
  await db.query(
    "update public.user_profiles set featured_card_ids=$1,is_public=true where user_id=$2",
    [[lr, otherLr], a]
  );
  const showcase = async () => {
    await login(b);
    try {
      return (
        await db.query("select public.get_profile($1)->'featuredCards' cards", [
          a
        ])
      ).rows[0].cards;
    } finally {
      await login(a);
    }
  };
  await db.exec("set role authenticated");
  assert.equal((await showcase())[0].prestige, false);
  await assert.rejects(
    visible([lr], Array(500).fill(ids.s)),
    /INVALID_PRESTIGE_BATCH/
  );
  assert.deepEqual(await visible([lr], [ids.l]), []);
  await assert.rejects(advance(2, ids.t), /PRESTIGE_NOT_READY/);
  await assert.rejects(advance(1, ids.x), /INVALID_PRESTIGE_CARD/);
  const first = await advance(1, ids.c);
  assert.equal(first.firstCard.id, ids.c);
  assert.equal(first.firstCard.owned, true);
  assert.equal(first.records[1].rank, 1);
  assert.ok(first.records[1].at);
  assert.equal(first.records[1].reached, 1);
  assert.equal(first.records[2], undefined);
  assert.deepEqual(await visible([lr, ...ssr], [ids.l, ids.c]), ["c:" + ids.c]);
  let share = (
    await db.query("select public.create_card_share($1,false) id", [lr])
  ).rows[0].id;
  const shared = async () =>
    (await db.query("select public.get_shared_card($1) value", [share])).rows[0]
      .value;
  // Give away a different required card, leaving both chosen cards in place.
  const checkSuspension = async () => {
    await db.exec("reset role");
    const state = await page();
    const frames = () => visible([lr, ...ssr], [ids.l, ids.l2, ids.c, ids.s]);
    const before = await frames();
    const transfer = owner =>
      db.query(
        "update public.user_cards set user_id=$1,is_first_owner=false where card_id=$2",
        [owner, ids.t]
      );
    const funds = async () =>
      (
        await db.query(
          "select karas_balance as k from public.user_profiles where user_id=$1",
          [a]
        )
      ).rows[0].k;
    const initial = await funds();
    await transfer(b);
    const incomplete = await page();
    assert.equal(incomplete.owned, incomplete.total - 1);
    assert.equal(incomplete.stage, state.stage);
    assert.deepEqual(incomplete.records, {});
    assert.equal(incomplete.worldRank, undefined);
    assert.equal(incomplete.masteredAt, undefined);
    assert.equal(incomplete.masters, undefined);
    assert.equal(
      (await albumList()).find(item => item.license === "Alpha").prestigeStage,
      undefined
    );
    for (let i = 1; i <= state.stage; i++) {
      const empty = await board(keys.Alpha, i);
      assert.deepEqual(empty, {
        total: 0,
        myIndex: null,
        myRank: null,
        items: []
      });
    }
    assert.equal(incomplete.firstCard.owned, true);
    assert.deepEqual(incomplete.masterCard, state.masterCard);
    assert.deepEqual(await frames(), []);
    const [suspended] = await showcase();
    assert.equal(suspended.prestige, false);
    assert.equal(suspended.prestigeStage, undefined);
    assert.equal(suspended.masterCard, undefined);
    assert.equal((await shared()).prestige, false);
    assert.equal((await shared()).master, false);
    if (state.stage === 3 && !state.masterCard) {
      await assert.rejects(setMaster(ids.l), /MASTER_CARD_UNAVAILABLE/);
    }
    await transfer(a);
    assert.deepEqual(await frames(), before);
    const restored = await page();
    assert.deepEqual(restored.records, state.records);
    assert.equal(restored.worldRank, state.worldRank);
    assert.equal(restored.masteredAt, state.masteredAt);
    assert.equal(
      (await albumList()).find(item => item.license === "Alpha").prestigeStage,
      state.stage
    );
    for (let i = 1; i <= state.stage; i++)
      assert.equal((await board(keys.Alpha, i)).myRank, 1);
    assert.equal((await shared()).prestige, state.stage >= 2);
    assert.equal(await funds(), initial);
    await db.exec("set role authenticated");
  };
  await checkSuspension();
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
  const eliteCard = (await showcase())[1];
  assert.equal(eliteCard.isEvolved, true);
  assert.equal(eliteCard.prestigeStage, 2);
  assert.equal(eliteCard.masterCard, undefined);
  assert.deepEqual(second.records[1], first.records[1]);
  assert.equal(second.records[2].rank, 1);
  assert.ok(second.records[2].at);
  await assert.rejects(setMaster(ids.c), /MASTER_CARD_UNAVAILABLE/);
  assert.equal(second.ssrInfinity, 1);
  assert.equal(second.second, null);
  assert.equal(second.first, ids.c);
  assert.equal(second.masterTitleId, "master_one_piece");
  assert.ok(!(await profile()).unlockedTitleIds.includes(second.masterTitleId));
  assert.deepEqual((await notices()).map(n => n.titleId).sort(), completed);
  const eliteTokens = [
    "c:" + ids.l,
    "c:" + ids.l2,
    "c:" + ids.c,
    "i:" + lr
  ].sort();
  assert.deepEqual(
    await visible([lr, ...ssr], [ids.l, ids.l2, ids.c, ids.t]),
    withStage(eliteTokens, 2)
  );
  await checkSuspension();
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
  // Neither LR needs to be Shiny. SSR Infinity may still use the legacy flag.
  await db.exec("begin");
  try {
    await db.query(
      "update public.user_cards set is_shiny=false where user_id=$1 and rarity='LR'",
      [a]
    );
    assert.equal((await advance(3)).stage, 3);
  } finally {
    await db.exec("rollback");
  }
  // Shiny Infinity satisfies the LR requirement without a regular copy.
  await db.query("update public.user_cards set is_shiny=true where id=$1", [
    lr
  ]);
  assert.equal((await page()).lrInfinity, 2);
  const master = await advance(3);
  assert.equal(master.stage, 3);
  assert.deepEqual(master.records, second.records);
  assert.deepEqual((await page()).records, master.records);
  assert.equal(master.worldRank, 1);
  assert.ok(master.masteredAt);
  assert.ok((await profile()).unseenTitleIds.includes(master.masterTitleId));
  assert.equal((await profile()).titleId, "collector");
  const notice = (await notices()).find(
    n => n.titleId === master.masterTitleId
  );
  assert.equal(notice.titleId, master.masterTitleId);
  assert.equal(notice.readAt, null);
  const push = (
    await db.query("select public.get_push_notification($1,$2) p", [
      notice.id,
      notice.createdAt
    ])
  ).rows[0].p;
  assert.equal(push.notification.titleId, master.masterTitleId);
  await login(b);
  assert.deepEqual(await notices(), []);
  assert.ok(!(await profile()).unlockedTitleIds.includes(master.masterTitleId));
  await login(a);
  await db.query("select public.mark_notification_read($1)", [notice.id]);
  assert.ok((await notices()).find(n => n.id === notice.id).readAt);
  await db.query(
    "select public.update_profile_appearance_titled('',null,$2,null,null,null,$1)",
    [master.masterTitleId, [lr, otherLr]]
  );
  assert.equal((await profile()).titleId, master.masterTitleId);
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
  await checkSuspension();
  const binderLR = async () =>
    (
      await db.query(
        "select public.get_binder_cards_page(null,$1,'','','LR',true,0,10,'rarity') value",
        [keys.Alpha]
      )
    ).rows[0].value.items.find(card => card.id === ids.l);
  assert.equal((await binderLR()).shiny, true);
  await assert.rejects(setMaster(ids.l), /INVALID_MASTER_CARD/);
  await db.exec("reset role");
  await db.query("update public.user_cards set is_evolved=false where id=$1", [
    lr
  ]);
  await assert.rejects(setMaster(ids.l), /INVALID_MASTER_CARD/);
  await db.query("update public.user_cards set is_evolved=true where id=$1", [
    lr
  ]);
  await db.exec("begin");
  try {
    await grant(a, ids.l);
    const regular = (await copies(ids.l)).find(id => id !== lr);
    const tile = await binderLR();
    assert.equal(tile.id, ids.l);
    assert.equal(tile.shiny, undefined);
    assert.equal(tile.isEvolved, undefined);
    const mixed = await setMaster(ids.l);
    assert.equal(mixed.masterCard.shiny, false);
    assert.equal(mixed.masterCard.isEvolved, false);
    const [shinyCopy] = await showcase();
    assert.equal(shinyCopy.shiny, true);
    assert.equal(shinyCopy.prestigeStage, 3);
    assert.equal(shinyCopy.masterCard, undefined);
    const frames = await visible([lr, regular], [ids.l]);
    assert.ok(frames.includes("i:" + lr));
    assert.equal(
      frames.find(item => item.token === "i:" + lr).frame,
      undefined
    );
    assert.equal(
      frames.find(item => item.token === "i:" + regular).frame,
      "solstice"
    );
    assert.equal((await shared()).master, false);
    await db.query("delete from public.user_cards where id=$1", [regular]);
    assert.equal((await page()).masterCard.owned, false);
    assert.equal((await page()).worldRank, 1);
    assert.equal(
      (await visible([lr], [ids.l])).some(item => item.frame),
      false
    );
  } finally {
    await db.exec("rollback");
  }
  await db.query("update public.user_cards set is_shiny=false where id=$1", [
    lr
  ]);
  await db.exec("set role authenticated");
  const selectedMaster = await setMaster(ids.l);
  assert.equal((await shared()).master, false);
  share = (await db.query("select public.create_card_share($1,false) id", [lr]))
    .rows[0].id;
  assert.equal(selectedMaster.masterCard.frame, "solstice");
  assert.equal((await shared()).master, true);
  await assert.rejects(setMaster(ids.l), /MASTER_CARD_UNAVAILABLE/);
  assert.equal(selectedMaster.masterCard.cardId, ids.l);
  assert.equal(selectedMaster.masteredAt, master.masteredAt);
  await checkSuspension();
  const [diamond, infinity] = await showcase();
  assert.deepEqual(diamond.masterCard, { cardId: ids.l, frame: "solstice" });
  assert.equal(infinity.masterCard, undefined);
  for (const card of [diamond, infinity]) {
    assert.equal(card.prestige, true);
    assert.equal(card.prestigeStage, 3);
    assert.equal(card.isEvolved, true);
  }
  assert.equal((await shared()).master, true);
  const shown = await visible([lr], [ids.l]);
  for (const token of ["i:" + lr, "c:" + ids.l]) {
    assert.ok(shown.includes(token));
    assert.equal(shown.find(item => item.token === token)?.frame, "solstice");
    assert.equal(shown.find(item => item.token === token)?.stage, 3);
  }
  await assert.rejects(setMaster(ids.c), /MASTER_CARD_UNAVAILABLE/);
  await db.exec("reset role");
  const ssrTokens = ssr.map(id => "i:" + id).sort();
  assert.deepEqual(await visible(ssr, [ids.x]), withStage(ssrTokens, 3));
  // A listing alone keeps the seller's rights. Only a settled sale moves the copy.
  await db.exec("begin");
  try {
    await db.query(
      "update public.user_profiles set karas_balance=100 where user_id=$1",
      [b]
    );
    for (const sold of [false, true]) {
      await login(a);
      const auction = (
        await db.query("select public.create_auction($1,10,15) id", [lr])
      ).rows[0].id;
      assert.equal((await shared()).master, true);
      if (sold) {
        await login(b);
        await db.query("select public.place_bid($1,20)", [auction]);
      }
      await db.query("update public.auctions set ends_at=now() where id=$1", [
        auction
      ]);
      await db.exec("select public.settle_expired_auctions()");
      assert.equal(
        (
          await db.query("select user_id from public.user_cards where id=$1", [
            lr
          ])
        ).rows[0].user_id,
        sold ? b : a
      );
      if (sold) assert.deepEqual(await visible([lr], []), []);
      await login(a);
      assert.equal((await shared()).master, !sold);
    }
  } finally {
    await db.exec("rollback");
  }
  await assert.rejects(advance(3), /PRESTIGE_NOT_READY/);
  assert.equal(
    (await albumList()).find(item => item.license === "Alpha").prestigeStage,
    3
  );
  assert.equal(await page(keys["No Infinity"]), null);
  await assert.rejects(
    advance(1, ids.low, keys["No Infinity"]),
    /PRESTIGE_NOT_READY/
  );
  const lrOnly = keys["No SSR"];
  await assert.rejects(advance(3, null, lrOnly), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_shiny=true where card_id=$1",
    [ids.lr]
  );
  const startLR = await advance(1, ids.lr, lrOnly);
  assert.equal(startLR.first, ids.lr);
  assert.equal(startLR.lr, 1);
  assert.equal(startLR.ssr, 0);
  assert.equal(startLR.lrInfinity, 0);
  assert.equal(startLR.ready, false);
  await assert.rejects(advance(3, null, lrOnly), /PRESTIGE_NOT_READY/);
  await db.query(
    "update public.user_cards set is_shiny=false,is_evolved=true where card_id=$1",
    [ids.lr]
  );
  const lrEnd = await page(lrOnly);
  assert.equal(lrEnd.total, 10);
  assert.equal(lrEnd.maxStage, 1);
  assert.equal(lrEnd.ready, false);
  assert.equal(lrEnd.masterTitleId, null);
  await assert.rejects(advance(2, null, lrOnly), /PRESTIGE_NOT_READY/);
  await assert.rejects(advance(3, null, lrOnly), /PRESTIGE_NOT_READY/);
  assert.equal((await profile()).titleId, master.masterTitleId);
  assert.deepEqual((await notices()).map(n => n.titleId).sort(), [
    ...completed,
    "master_one_piece"
  ]);
  assert.equal(lrEnd.records[1].rank, 1);
  assert.equal(lrEnd.records[2], undefined);
  assert.equal((await board(lrOnly, 2)).total, 0);
  assert.equal((await board(lrOnly, 3)).total, 0);
  await assert.rejects(setMaster(ids.lr, lrOnly), /MASTER_CARD_UNAVAILABLE/);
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
  assert.equal((await page(keys.Beta)).maxStage, 1);
  await assert.rejects(advance(3, null, keys.Beta), /PRESTIGE_NOT_READY/);
  const solo = await advance(1, ids.solo, keys.Solo);
  assert.equal(solo.records[1].rank, 1);
  await advance(2, null, keys.Solo);
  assert.equal((await advance(3, null, keys.Solo)).stage, 3);
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    b,
    ids.l
  ]);
  assert.equal((await page()).masterCard.owned, false);
  assert.equal((await page(keys.Solo)).worldRank, 1);
  await grant(b, ids.solo);
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity,is_evolved) select $1,id,rarete_base,rarete_base='LR' from public.cards where source='test' and source_id like 'Solo%'",
    [b]
  );
  await db.query(
    "update public.user_cards set is_evolved=true,is_shiny=true where user_id=$1 and card_id=$2",
    [b, ids.solo]
  );
  await login(b);
  await advance(1, ids.solo, keys.Solo);
  await advance(2, null, keys.Solo);
  const runnerUp = await advance(3, null, keys.Solo);
  assert.equal(runnerUp.records[1].rank, 2);
  assert.equal(runnerUp.records[1].reached, 2);
  assert.equal(runnerUp.records[2].rank, 2);
  assert.equal(runnerUp.worldRank, 2);
  assert.equal(runnerUp.masters, 2);
  assert.equal(
    (await setMaster(ids.solo, keys.Solo)).masterCard.frame,
    "solstice"
  );
  assert.equal((await page()).masterCard, undefined);
  assert.deepEqual(await visible([lr], [ids.l]), []);
  assert.equal((await shared()).prestige, false);
  assert.equal((await shared()).master, false);
  const buyer = await page();
  assert.equal(buyer.stage, 0);
  assert.equal(buyer.first, null);
  assert.equal(buyer.lrInfinity, 1);
  await login(a);
  assert.equal((await page()).stage, 3);
  assert.deepEqual((await page()).records, {});
  assert.equal((await board(keys.Alpha, 2)).total, 0);
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    a,
    ids.l
  ]);
  assert.deepEqual((await page()).records, master.records);
  const soloRecord = (await page(keys.Solo)).records[1];
  assert.equal(soloRecord.rank, 1);
  assert.equal(soloRecord.at, solo.records[1].at);
  assert.equal(soloRecord.reached, 2);
  await db.query(
    "update public.user_profiles set is_public=true where user_id in ($1,$2)",
    [a, b]
  );
  const avatar =
    "https://api.yokkai-collec.com/storage/v1/object/public/avatars/" +
    a +
    "/prestige.gif";
  await db.query(
    "select public.billing_set_manual_pro_access($1,true,'Disposable prestige board avatar test')",
    [a]
  );
  await db.query(
    "update public.user_profiles set avatar_url=$2 where user_id=$1",
    [a, avatar]
  );
  await db.query(
    "insert into public.profile_customizations(user_id,style) values($1,$2)",
    [a, JSON.stringify({ avatarFrame: "orbit" })]
  );
  await db.exec("set role authenticated");
  await assert.rejects(board(keys.Solo, 4), /INVALID_PRESTIGE/);
  const eliteBoard = await board(keys.Alpha, 2);
  assert.equal(eliteBoard.total, 1);
  assert.equal(eliteBoard.items[0].at, second.records[2].at);
  assert.equal((await board(keys.Solo, 2)).total, 2);
  assert.equal((await board(keys.Solo, 1)).items[0].at, solo.records[1].at);
  await login(b);
  const top = await board(keys.Solo, 3, 0, 1);
  assert.equal(top.total, 2);
  assert.equal(top.myRank, 2);
  assert.equal(top.myIndex, 1);
  assert.equal(top.items.length, 1);
  assert.equal(top.items[0].mine, false);
  assert.equal(top.items[0].playerId, a);
  assert.equal(top.items[0].avatar, avatar);
  assert.equal(top.items[0].profileStyle.active, true);
  assert.equal(top.items[0].profileStyle.style.avatarFrame, "orbit");
  assert.equal(
    (await board(keys.Solo, 3, 1, 1)).items[0].profileStyle.active,
    false
  );
  const visit = async () =>
    (
      await db.query(
        "select public.get_binder_cards_page($1,$2,'','', 'LR',false,0,1,'rarity') value",
        [top.items[0].playerId, keys.Alpha]
      )
    ).rows[0].value;
  const visited = await visit();
  assert.ok(!("settled" in visited.prestige));
  assert.equal(visited.prestige.firstCard.id, ids.c);
  assert.equal(visited.prestige.firstCard.name, "C");
  assert.equal(visited.prestige.masterCard.cardId, ids.l);
  assert.ok(!visited.items.some(card => card.id === ids.c));
  assert.equal((await board(keys.Solo, 3, 1, 1)).items[0].mine, true);
  await db.exec("reset role");
  // The runner-up becomes #1 at both milestones until the original winner returns.
  const moved = await db.query(
    "update public.user_cards set user_id=$1 where card_id=$2 and user_id=$3 returning id",
    [b, ids.solo, a]
  );
  for (const stage of [1, 2, 3]) {
    const live = await board(keys.Solo, stage);
    assert.equal(live.total, 1);
    assert.equal(live.myRank, 1);
    assert.equal(live.myIndex, 0);
    assert.equal(live.items[0].playerId, b);
    assert.equal(live.items[0].rank, 1);
  }
  const leading = await page(keys.Solo);
  assert.equal(leading.worldRank, 1);
  assert.equal(leading.masters, 1);
  assert.equal(leading.records[1].rank, 1);
  assert.equal(leading.records[1].reached, 1);
  await db.query("update public.user_cards set user_id=$1 where id=$2", [
    a,
    moved.rows[0].id
  ]);
  for (const stage of [1, 2, 3]) {
    const again = await board(keys.Solo, stage);
    assert.equal(again.myRank, 2);
    assert.equal(again.myIndex, 1);
    assert.equal(again.items[0].playerId, a);
    assert.equal(again.items[0].rank, 1);
  }
  assert.equal((await page(keys.Solo)).worldRank, 2);
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    b,
    ids.l
  ]);
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [a]
  );
  await assert.rejects(visit(), /PROFILE_PRIVATE/);
  const filtered = await board(keys.Solo, 3);
  assert.equal(filtered.total, 1);
  assert.equal(filtered.myIndex, 0);
  assert.equal(filtered.items[0].rank, 2);
  assert.equal((await board(keys.Alpha, 2)).myRank, null);
  await login(a);
  assert.equal((await board(keys.Solo, 3)).myRank, 1);
  await db.query(
    "update auth.users set banned_until=now()+interval '1 day' where id=$1",
    [b]
  );
  const afterBan = await board(keys.Solo, 3);
  assert.equal(afterBan.total, 1);
  assert.equal(afterBan.items[0].rank, 1);
  assert.deepEqual(await visible([lr], [ids.l]), []);

  // L belongs to both binders. Beta still grants its regular frame while
  // Alpha (the only source of Solstice) is missing T.
  await db.query(
    "insert into public.card_franchises(card_id,franchise,position) values($1,'Beta',2)",
    [ids.l]
  );
  await db.exec("select public.refresh_catalogue_links_cache()");
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    b,
    ids.t
  ]);
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    a,
    ids.l
  ]);
  // A second required rarity has arrived. Beta can now reach Elite.
  await login(a);
  await advance(2, null, keys.Beta);
  assert.deepEqual(
    await visible([lr], [ids.l]),
    withStage(["c:" + ids.l, "i:" + lr], 2)
  );
  await db.query("update public.user_cards set user_id=$1 where card_id=$2", [
    a,
    ids.t
  ]);
  assert.deepEqual(await visible([lr], [ids.l]), shown);
});

test("Prestige keeps one real variant and separates global ranks from viewer visibility", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const q = async (s, params = []) => (await db.query(s, params)).rows;
  const one = async (s, p = []) => (await q(s, p))[0]?.v;

  const a = "bea07100-0000-4000-8000-000000000001",
    b = "bea07100-0000-4000-8000-000000000002";
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  for (const [id, pseudo] of [
    [a, "PrestigeA"],
    [b, "PrestigeB"]
  ])
    await q("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [
      id,
      JSON.stringify({ pseudo })
    ]);
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url)
 select 'test','A'||i,'A'||i,'SERIE','Alpha',(case when i=1 then 'LR' when i=2 then 'SSR' else 'C' end)::public.card_rarity,'' from generate_series(1,10) i;
 select public.refresh_catalogue_links_cache();`);
  const id = await one("select id v from public.cards where source_id='A1'");
  const key = await one(
    "select binder_key v from public.catalogue_binder_links where card_id=$1",
    [id]
  );
  const login = async u =>
    q("select set_config('request.jwt.claim.sub',$1,false)", [u]);
  const page = async () =>
    await one(
      "select public.get_binder_cards_page(null,$1,'','', 'LR',false,0,10,'rarity') v",
      [key]
    );
  const board = stage =>
    one("select public.get_binder_stage_leaderboard($1,$2,0,1) v", [
      key,
      stage
    ]);
  for (const u of [a, b]) {
    await login(u);
    await q(
      "insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny) select $1,id,rarete_base,rarete_base in ('LR','SSR'),rarete_base='SSR' from public.cards where source='test'",
      [u]
    );
    if (u === a)
      await q(
        "insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny) values($1,$2,'LR',false,true)",
        [a, id]
      );
    for (let i = 1; i <= 3; i++)
      await one("select public.advance_binder_prestige($1,$2,$3) v", [
        key,
        i,
        i === 1 ? id : null
      ]);
    await one("select public.set_master_card($1,$2) v", [key, id]);
  }
  await login(a);
  // Page projection must survive catalogue invalidation and an inventory change
  // without keeping any cached entitlement for a card that left the collection.
  const projected = () =>
    one(
      "select public.prestige_page_ids($1,array(select id from public.cards where source='test')) v",
      [a]
    );
  const allIds = (await q("select id from public.cards where source='test'"))
    .map(c => c.id)
    .sort();
  assert.deepEqual((await projected()).sort(), allIds);
  await db.exec("begin");
  await db.exec(
    "update public.catalogue_links_cache_state set version=version+1 where singleton; delete from public.catalogue_binder_links_cache"
  );
  assert.deepEqual((await projected()).sort(), allIds);
  await q("delete from public.user_cards where user_id=$1 and card_id=$2", [
    a,
    id
  ]);
  assert.deepEqual(await projected(), []);
  await db.exec("rollback");
  await db.exec("begin");
  await q("delete from public.user_cards where user_id=$1 and card_id=$2", [
    a,
    id
  ]);
  assert.deepEqual(await projected(), []);
  await db.exec("rollback");
  const flags = async () => {
    const { shiny, isEvolved, image } = (await page()).prestige.firstCard;
    return [shiny, isEvolved, image];
  };
  assert.deepEqual(await flags(), [false, true, ""]);
  const art = "https://i.imgur.com/abcd123.jpg";
  await q(
    "update public.user_cards set custom_image_url=$3 where user_id=$1 and card_id=$2 and is_shiny",
    [a, id, art]
  );
  assert.deepEqual(await flags(), [true, false, art]);
  await q(
    "update public.user_cards set is_evolved=true where user_id=$1 and card_id=$2 and is_shiny",
    [a, id]
  );
  assert.deepEqual(await flags(), [true, true, art]);
  assert.equal((await page()).prestige.masterCard.shiny, false);

  await q(
    "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2)",
    [a, b]
  );
  for (const [user, rank] of [
    [a, 1],
    [b, 2]
  ]) {
    await login(user);
    for (const stage of [1, 2, 3]) {
      const visible = await board(stage);
      assert.deepEqual(
        visible.items.map(x => x.playerId),
        [user]
      );
      assert.equal(visible.total, 1);
      assert.equal(visible.myRank, rank);
      assert.equal(visible.myIndex, 0);
    }
    assert.equal((await page()).prestige.masters, 2);
  }
  await q(
    "delete from public.user_blocks where blocker_id=$1 and blocked_id=$2",
    [a, b]
  );
  assert.equal((await board(3)).myIndex, 1);
  const onlyRunnerUp = async () => {
    for (const stage of [1, 2, 3]) {
      const live = await board(stage);
      assert.equal(live.total, 1);
      assert.equal(live.myRank, 1);
      assert.equal(live.items[0].playerId, b);
    }
    const state = (await page()).prestige;
    assert.equal(state.masters, 1);
    assert.equal(state.players, 1);
    assert.equal(state.worldRank, 1);
    assert.equal(state.records[1].reached, 1);
    assert.equal(state.records[2].reached, 1);
  };
  await q(
    "update auth.users set banned_until=now()+interval '1 day' where id=$1",
    [a]
  );
  await onlyRunnerUp();
  await q("update auth.users set banned_until=null where id=$1", [a]);
  assert.equal((await board(3)).myRank, 2);
  await q("select public.begin_account_deletion($1)", [a]);
  await onlyRunnerUp();
});

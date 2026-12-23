import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Daily bonuses follow the pack window and never duplicate currency, credits or titles", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = "2a4b4367-c942-4cc7-9823-909724365d22";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
    [user, JSON.stringify({ pseudo: "LoginTester" })]
  );
  for (const rarity of ["SR", "SSR", "LR"])
    await db.query(
      "insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source) values($1,$1,'Anime/Manga','Daily Login',$2,'https://example.test/card.png','test')",
      ["login-" + rarity, rarity]
    );
  const read = async (sql, params = []) =>
    (await db.query(sql, params)).rows[0].result;
  const balance = () =>
    read(
      "select karas_balance as result from public.user_profiles where user_id=$1",
      [user]
    );
  const initial = await balance();
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const rpc = (action, day = null, title = null) =>
    read("select public.daily_login_bonus($1,$2,$3) as result", [
      action,
      day,
      title
    ]);
  await db.exec("set role anon");
  await assert.rejects(rpc("visit"), /permission denied/);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.query("select * from public.daily_login_rewards"),
    /permission denied/
  );
  const first = await rpc("visit");
  assert.equal(first.rewards.length, 15);
  const first28 = [
    ...first.rewards,
    ...(await db.query("select * from public.login_gifts(16,13)")).rows
  ];
  assert.deepEqual(
    ["karas", "regular", "packs"].map(field =>
      first28.reduce((n, d) => n + d[field], 0)
    ),
    [1195, 40, 0]
  );
  await assert.rejects(rpc("wear", null, "gilded"), /LEGACY_NOT_UNLOCKED/);
  assert.equal(first.firstVisit, true);
  assert.equal((await rpc("visit")).firstVisit, false);
  assert.equal((await rpc("claim", "2000-01-01")).granted, false);
  await assert.rejects(rpc("equip", null, "login_365"), /TITLE_NOT_UNLOCKED/);
  const one = await rpc("claim", first.day);
  assert.deepEqual(
    [one.total, one.streak, one.karas, one.claimed],
    [1, 1, 10, true]
  );
  assert.equal((await rpc("claim", first.day)).granted, false);
  await db.exec("reset role");
  assert.equal(await balance(), initial + 10);
  async function advance(days, gap) {
    await db.exec("reset role");
    await db.query(
      "update public.daily_login_rewards set total=$1,claimed_on=claimed_on-$2::integer,shown_on=null where user_id=$3",
      [days, gap, user]
    );
    await db.exec("set role authenticated");
    const visit = await rpc("visit");
    assert.equal(visit.firstVisit, true);
    return rpc("claim", visit.day);
  }
  const week = await advance(6, 2);
  assert.deepEqual(
    [week.total, week.streak, week.karas, week.regular, week.packs],
    [7, 1, 100, 10, 0]
  );
  const status = () =>
    read("select public.get_decision_pack_status() as result");
  const open = () => read("select public.open_decision_pack() as result");
  assert.equal((await status()).remaining, 1);
  await db.exec("reset role");
  assert.equal(await balance(), initial + 110);
  const month = await advance(29, 2);
  assert.deepEqual(
    [month.total, month.karas, month.regular, month.packs],
    [30, 500, 0, 1]
  );
  assert.equal((await status()).remaining, 2);
  const cards = await open();
  assert.equal((await status()).bonus, 1);
  await db.query("select public.keep_decision_pack_card($1)", [
    cards[0].instanceId
  ]);
  const bonus = await open();
  assert.equal((await status()).bonus, 0);
  assert.deepEqual(await open(), bonus);
  await db.exec("reset role");
  const beforeYear = await balance();
  const year = await advance(364, 1);
  assert.deepEqual(
    [year.streak, year.best, year.karas, year.packs, year.title],
    [2, 2, 5000, 5, "login_365"]
  );
  assert.equal((await rpc("equip", null, year.title)).equipped, year.title);
  assert.equal((await status()).bonus, 5);
  await db.exec("reset role");
  assert.equal(await balance(), beforeYear + 5000);
  assert.equal(year.serials.solstice, 1);
  assert.equal(year.serials.immortal, null);
  await db.exec("set role authenticated");
  assert.deepEqual((await rpc("wear", null, "bronze")).worn, ["bronze"]);
  assert.deepEqual((await rpc("wear", null, "diamond")).worn, ["diamond"]);
  assert.deepEqual((await rpc("wear", null, "gilded")).worn, [
    "diamond",
    "gilded"
  ]);
  assert.deepEqual(
    (await read("select public.get_profile(null) as result")).profileStyle
      .legacy,
    ["diamond", "gilded"]
  );
  await assert.rejects(rpc("wear", null, "immortal"), /LEGACY_NOT_UNLOCKED/);
  await assert.rejects(rpc("wear", null, "solstice"), /LEGACY_NOT_UNLOCKED/);
  assert.deepEqual((await rpc("remove", null, "diamond")).worn, ["gilded"]);
  assert.equal(year.regular, 10);
  assert.equal(year.complete, true);
  assert.equal((await rpc("claim", first.day)).granted, false);
  assert.deepEqual((await rpc("visit")).serials, year.serials);
  await db.exec("reset role");
  await db.query(
    "update public.daily_login_rewards set claimed_on=claimed_on-1,shown_on=null where user_id=$1",
    [user]
  );
  await db.exec("set role authenticated");
  const finished = await rpc("visit");
  assert.equal(finished.firstVisit, false);
  assert.equal(finished.claimed, true);
  assert.equal(finished.complete, true);
  assert.ok(finished.milestones.every(m => m.days <= 365));
  assert.equal((await rpc("claim", finished.day)).granted, false);
  assert.equal((await rpc("visit")).total, 365);
  await assert.rejects(rpc("wear", null, "supernova"), /LEGACY_NOT_UNLOCKED/);
  await db.exec("reset role");
  await db.query(
    "update public.daily_login_rewards set total=1000,immortal=42 where user_id=$1",
    [user]
  );
  await db.exec("set role authenticated");
  const veteran = await rpc("claim", finished.day);
  assert.equal(veteran.granted, false);
  assert.equal(veteran.serials.immortal, 42);
  await db.exec("reset role");
  assert.equal(
    await read(
      "select total as result from public.daily_login_rewards where user_id=$1",
      [user]
    ),
    1000
  );
});

test("All 365 days pay Karas, weekly Regular Packs, progressive Decision Packs and the final bundle", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = "2a4b4367-c942-4cc7-9823-909724365d23";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
    [user, JSON.stringify({ pseudo: "CycleTester" })]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  const balances = async () =>
    (
      await db.query(
        "select bonus_regular_packs,karas_balance from public.user_profiles where user_id=$1",
        [user]
      )
    ).rows[0];
  const initial = await balances();
  const gifts = (await db.query("select * from public.login_gifts(1,365)"))
    .rows;
  assert.equal(gifts.length, 365);
  const decisionPacks = [1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4];
  const backs = new Map([
    [60, "eclipse"],
    [150, "blood_moon"],
    [270, "hunter_license"]
  ]);
  for (const [day, id] of backs) {
    assert.deepEqual(gifts[day - 1].items, [id]);
    assert.equal(gifts[day - 1].featured, true);
  }
  const frameDays = new Map([
    [10, "ink30"],
    [20, "light30"],
    [30, "steel30"],
    [75, "ink180"],
    [135, "light180"],
    [180, "steel180"],
    [225, "ink365"],
    [300, "light365"],
    [365, "steel365"]
  ]);
  assert.deepEqual(
    gifts.flatMap(g =>
      g.items
        .filter(id => /^(ink|light|steel|frame)\d+$/.test(id))
        .map(id => [g.day, id])
    ),
    [...frameDays]
  );
  for (const [day, id] of frameDays) {
    assert.equal(gifts[day - 1].featured, true);
    assert.deepEqual(
      gifts[day - 1].items,
      day === 365 ? [id, "solstice", "gilded"] : [id]
    );
  }
  assert.deepEqual(
    (await db.query("select day from public.login_gifts(364,15)")).rows,
    [{ day: 364 }, { day: 365 }]
  );
  assert.equal(
    (await db.query("select day from public.login_gifts(366,1)")).rows.length,
    0
  );
  let karas = 0,
    regular = 0,
    packs = 0;
  for (let n = 1; n <= 365; n++) {
    if (n > 1)
      await db.query(
        "update public.daily_login_rewards set claimed_on=claimed_on-1,shown_on=null where user_id=$1",
        [user]
      );
    await db.exec("set role authenticated");
    const visit = (
      await db.query("select public.daily_login_bonus('visit') as v")
    ).rows[0].v;
    const claim = async () =>
      (
        await db.query("select public.daily_login_bonus('claim',$1) as v", [
          visit.day
        ])
      ).rows[0].v;
    const wear = async id =>
      (
        await db.query(
          "select public.daily_login_bonus('wear', null, $1) as v",
          [id]
        )
      ).rows[0].v;
    const frame = frameDays.get(n);
    const back = backs.get(n);
    if (back) {
      await assert.rejects(wear(back), /LEGACY_NOT_UNLOCKED/);
      await assert.rejects(
        db.query("select public.set_my_invocation_card_back($1)", [back]),
        /COSMETIC_NOT_OWNED/
      );
    }
    if (frame) await assert.rejects(wear(frame), /LEGACY_NOT_UNLOCKED/);
    const paid = await claim();
    if (back) {
      assert.equal(paid.milestones.find(m => m.days === n).items[0], back);
      assert.deepEqual((await wear(back)).worn, [...paid.worn, back]);
      const shop = (
        await db.query("select public.get_card_cosmetic_shop() as v")
      ).rows[0].v;
      assert.equal(shop.invocationBack, back);
      assert.equal(shop.items.find(i => i.id === back).quantity, 1);
      await assert.rejects(
        db.query("select public.buy_card_cosmetic($1,1,1,gen_random_uuid())", [
          back
        ]),
        /COSMETIC_UNAVAILABLE/
      );
      if (n > 60) {
        assert.deepEqual((await wear("eclipse")).worn, [
          ...paid.worn,
          "eclipse"
        ]);
        await db.query("select public.set_my_invocation_card_back($1)", [back]);
      }
      const removed = (
        await db.query(
          "select public.daily_login_bonus('remove',null,$1) as v",
          [back]
        )
      ).rows[0].v;
      assert.deepEqual(removed.worn, paid.worn);
      assert.equal((await claim()).granted, false);
    }
    if (frame) {
      assert.equal(paid.milestones.find(m => m.days === n).items[0], frame);
      await assert.rejects(wear("frame" + n), /LEGACY_NOT_UNLOCKED/);
      if (n === 365) await wear("gilded");
      for (const [day, id] of frameDays) {
        if (day > n) {
          await assert.rejects(wear(id), /LEGACY_NOT_UNLOCKED/);
          continue;
        }
        const equipped = await wear(id);
        assert.deepEqual(equipped.worn, n === 365 ? ["gilded", id] : [id]);
        assert.equal(equipped.granted, false);
        assert.equal(equipped.total, n);
        assert.deepEqual(equipped.serials, paid.serials);
      }
      if (n === 365) {
        assert.deepEqual((await wear("light30")).worn, ["gilded", "light30"]);
        const profile = (await db.query("select public.get_profile(null) as v"))
          .rows[0].v;
        assert.deepEqual(profile.profileStyle.legacy, ["gilded", "light30"]);
        const removed = (
          await db.query(
            "select public.daily_login_bonus('remove',null,'light30') as v"
          )
        ).rows[0].v;
        assert.deepEqual(removed.worn, ["gilded"]);
      }
    }
    const expected = visit.rewards.find(g => g.day === n);
    assert.deepEqual(expected, gifts[n - 1]);
    assert.ok(expected.karas > 0);
    assert.equal(expected.regular, n % 7 === 0 || n === 365 ? 10 : 0);
    assert.equal(
      expected.packs,
      n === 365 ? 5 : n % 30 === 0 ? decisionPacks[n / 30 - 1] : 0
    );
    karas += paid.karas;
    regular += paid.regular;
    packs += paid.packs;
    if (n === 29) assert.deepEqual([karas, regular], [1230, 40]);
    if (n === 30) assert.equal(paid.karas, 500);
    if (n === 210)
      assert.deepEqual([paid.karas, paid.regular, paid.packs], [2100, 10, 3]);
    assert.equal(paid.complete, n === 365);
    assert.deepEqual(
      [paid.total, paid.karas, paid.packs, paid.regular],
      [n, expected.karas, expected.packs, expected.regular]
    );
    assert.equal((await claim()).granted, false);
    await db.exec("reset role");
  }
  const final = await balances();
  assert.deepEqual([karas, regular, packs], [50950, 530, 35]);
  assert.equal(
    (
      await db.query(
        "select credits from public.daily_login_rewards where user_id=$1",
        [user]
      )
    ).rows[0].credits,
    packs
  );
  assert.equal(
    final.bonus_regular_packs - initial.bonus_regular_packs,
    regular
  );
  assert.equal(final.karas_balance - initial.karas_balance, karas);
  t.diagnostic(JSON.stringify({ karas, regular, packs }));
});

test("Only editors may set a specific gift. Edits cannot move exclusives or change paid receipts.", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = "2a4b4367-c942-4cc7-9823-909724365d24";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
    [user, JSON.stringify({ pseudo: "GiftTester" })]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  const insert =
    "insert into public.login_day_gifts(day,karas,regular,packs) values(1400,99,2,1)";
  await assert.rejects(db.exec(insert), /permission denied/);
  assert.equal(
    (
      await db.query(
        "update public.login_day_gifts set karas=1 where day=365 returning day"
      )
    ).rows.length,
    0
  );
  await assert.rejects(
    db.query("insert into public.login_gift_editors values($1)", [user]),
    /permission denied/
  );
  await db.exec("reset role");
  await db.query("insert into public.login_gift_editors values($1)", [user]);
  await db.query(
    "insert into public.daily_login_rewards(user_id,total) values($1,138)",
    [user]
  );
  await db.exec("set role authenticated");
  await assert.rejects(db.exec(insert), /permission denied/);
  assert.equal(
    (await db.query("select * from public.login_day_gifts where day>365")).rows
      .length,
    0
  );
  assert.equal(
    (
      await db.query(
        "update public.login_day_gifts set karas=99 where day=366 returning day"
      )
    ).rows.length,
    0
  );
  await db.exec(
    "update public.login_day_gifts set karas=99,regular=2,packs=1 where day=139"
  );
  await assert.rejects(
    db.exec("update public.login_day_gifts set day=1600 where day=365"),
    /permission denied/
  );
  await assert.rejects(
    db.exec("update public.login_day_gifts set karas=-1 where day=1"),
    /check constraint/
  );
  const read = async q => (await db.query(q)).rows[0].v;
  const preview = await read("select public.daily_login_bonus('visit') as v");
  const claim = async () =>
    (
      await db.query("select public.daily_login_bonus('claim',$1) as v", [
        preview.day
      ])
    ).rows[0].v;
  const paid = await claim();
  assert.deepEqual(
    [paid.karas, paid.regular, paid.packs, paid.total],
    [99, 2, 1, 139]
  );
  await db.exec("update public.login_day_gifts set karas=70 where day=139");
  assert.equal(
    await read("select karas as v from public.login_gifts(139,1)"),
    70
  );
  const same = await claim();
  assert.equal(same.granted, false);
  assert.equal(same.rewards.find(g => g.day === 139).karas, 99);
  assert.equal(
    await read(
      "select count(*)::integer as v from public.login_gifts(1,10000000)"
    ),
    0
  );
});

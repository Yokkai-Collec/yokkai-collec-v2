import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import {
  pgliteMigrationSource,
  replayMigrations
} from "../scripts/replay-migrations.mjs";

test("Moving the final Decision bundle only credits players who passed 345 but not 360", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261223009000_login_final_spacing.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  t.after(() => db.close());
  for (const day of [344, 345, 359, 360, 365]) {
    const user = "2a4b4367-c942-4cc7-9823-909724365" + day;
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [user, JSON.stringify({ pseudo: "Spacing" + day })]
    );
    await db.query(
      "insert into public.daily_login_rewards(user_id,total,last_gift,credits) select $1,day,to_jsonb(g),2 from public.login_day_gifts g where day=$2",
      [user, day]
    );
  }
  const balances = async () =>
    (
      await db.query(
        "select total,last_gift,karas_balance,credits from public.daily_login_rewards join public.user_profiles using(user_id) order by total"
      )
    ).rows;
  const before = await balances();
  await db.exec(
    pgliteMigrationSource(readFileSync(new URL(migration, directory), "utf8"))
  );
  const after = await balances();
  assert.deepEqual(
    after,
    before.map(row =>
      [345, 359].includes(row.total)
        ? {
            ...row,
            karas_balance: row.karas_balance + 3560,
            credits: row.credits + 4
          }
        : row
    )
  );
});

test("Day 180 upgrade preserves the day 365 pack state and only pays the difference", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261223010000_login_half_year.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  t.after(() => db.close());
  for (const [i, total] of [179, 180, 365, 365].entries()) {
    const user = "2a4b4367-c942-4cc7-9823-909724365d3" + i;
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [user, JSON.stringify({ pseudo: "HalfYear" + i })]
    );
    await db.query(
      "insert into public.daily_login_rewards(user_id,total,last_gift,gold_available) select $1,day,to_jsonb(g),$2 from public.login_day_gifts g where day=$3",
      [user, i === 3, total]
    );
  }
  const balances = async () =>
    (
      await db.query(
        "select total,karas_balance,bonus_regular_packs,credits,gold_available from public.daily_login_rewards join public.user_profiles using(user_id) order by user_id"
      )
    ).rows;
  const before = await balances();
  await db.exec(
    pgliteMigrationSource(readFileSync(new URL(migration, directory), "utf8"))
  );
  assert.deepEqual(
    await balances(),
    before.map(row =>
      row.total < 180
        ? row
        : {
            ...row,
            karas_balance: row.karas_balance + 500,
            bonus_regular_packs: row.bonus_regular_packs + 10,
            credits: row.credits + 2
          }
    )
  );
  const { rows } = await db.query(
    "select gold_180_available,last_gift=to_jsonb(g) as current_receipt from public.daily_login_rewards join public.login_day_gifts g on g.day=total order by user_id"
  );
  assert.deepEqual(
    rows.map(row => row.gold_180_available),
    [false, true, true, true]
  );
  assert.ok(rows.every(row => row.current_receipt));
});

test("Annual redistribution credits cumulative shortfalls without debiting players or replaying claims", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261223011000_login_annual_balance.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  t.after(() => db.close());
  const cases = [
    [0, 0, 0, 0],
    [1, 165, 10, 0],
    [60, 1475, 10, 1],
    [180, 3330, 10, 3],
    [344, 3390, 10, 3],
    [345, 0, 10, 0],
    [364, 500, 0, 0],
    [365, 500, 0, 0]
  ];
  for (const [day] of cases) {
    const user =
      "2a4b4367-c942-4cc7-9823-909724365" + String(day).padStart(3, "0");
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [user, JSON.stringify({ pseudo: "Balance" + day })]
    );
    await db.query(
      "insert into public.daily_login_rewards(user_id,total,last_gift,credits,gold_180_available,gold_available) values($1,$2,(select to_jsonb(g) from public.login_day_gifts g where g.day=$2),1,$3,$4)",
      [user, day, day === 180, day === 365]
    );
  }
  const balances = async () =>
    (
      await db.query(
        "select total,last_gift,karas_balance,bonus_regular_packs,credits,gold_180_available,gold_available from public.daily_login_rewards join public.user_profiles using(user_id) order by total"
      )
    ).rows;
  const before = await balances();
  await db.exec(
    pgliteMigrationSource(readFileSync(new URL(migration, directory), "utf8"))
  );
  assert.deepEqual(
    await balances(),
    cases.map(([total, karas, regular, packs], i) => ({
      ...before[i],
      total,
      karas_balance: before[i].karas_balance + karas,
      bonus_regular_packs: before[i].bonus_regular_packs + regular,
      credits: before[i].credits + packs
    }))
  );
});

test("Daily bonuses follow the pack window and never duplicate currency, credits or titles", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = "2a4b4367-c942-4cc7-9823-909724365d22";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
    [user, JSON.stringify({ pseudo: "LoginTester" })]
  );
  for (const rarity of ["C", "R", "SR", "SSR", "LR"])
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
  const tomorrow = await read(
    "select to_char(to_timestamp($1::double precision / 1000) at time zone 'Europe/Paris','YYYY-MM-DD HH24:MI:SS') as result",
    [first.resetAt]
  );
  const resetDate = new Date(first.day);
  resetDate.setUTCDate(resetDate.getUTCDate() + 1);
  assert.equal(tomorrow, resetDate.toISOString().slice(0, 10) + " 20:00:00");
  assert.ok(first.resetAt > first.serverNow);
  assert.equal(first.rewards.length, 15);
  const first28 = [
    ...first.rewards,
    ...(await db.query("select * from public.login_gifts(16,13)")).rows
  ];
  assert.deepEqual(
    ["karas", "regular", "packs"].map(field =>
      first28.reduce((n, d) => n + d[field], 0)
    ),
    [1600, 50, 0]
  );
  await assert.rejects(rpc("wear", null, "gilded"), /LEGACY_NOT_UNLOCKED/);
  assert.equal(first.firstVisit, true);
  assert.equal((await rpc("visit")).firstVisit, false);
  assert.equal((await rpc("claim", "2000-01-01")).granted, false);
  await assert.rejects(rpc("equip", null, "login_365"), /TITLE_NOT_UNLOCKED/);
  const one = await rpc("claim", first.day);
  assert.deepEqual(
    [one.total, one.streak, one.karas, one.regular, one.claimed],
    [1, 1, 175, 10, true]
  );
  assert.equal((await rpc("claim", first.day)).granted, false);
  await db.exec("reset role");
  assert.equal(await balance(), initial + 175);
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
    [7, 1, 150, 10, 0]
  );
  const status = () =>
    read("select public.get_decision_pack_status() as result");
  const open = () => read("select public.open_decision_pack() as result");
  assert.equal((await status()).remaining, 1);
  await db.exec("reset role");
  assert.equal(await balance(), initial + 325);
  const month = await advance(29, 2);
  assert.deepEqual(
    [month.total, month.karas, month.regular, month.packs],
    [30, 1000, 0, 1]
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
  const regularStatus = () =>
    read("select public.get_regular_pack_status() as result");
  const openGold = () => read("select public.open_gold_pack() as result");
  await db.exec("set role authenticated");
  assert.equal((await regularStatus()).goldPacks, 0);
  await assert.rejects(openGold(), /PACK_NOT_READY/);
  const half = await advance(179, 2);
  assert.deepEqual(
    [half.karas, half.regular, half.packs, half.title, half.goldDays],
    [2500, 10, 4, "login_180", [180]]
  );
  assert.equal((await rpc("claim", half.day)).granted, false);
  assert.equal((await regularStatus()).goldPacks, 1);
  assert.equal((await status()).bonus, 4);
  await db.exec("reset role");
  const beforeYear = await balance();
  const year = await advance(364, 1);
  assert.deepEqual(
    [year.streak, year.best, year.karas, year.packs, year.title],
    [2, 2, 5000, 5, "login_365"]
  );
  assert.equal((await rpc("equip", null, year.title)).equipped, year.title);
  assert.equal((await status()).bonus, 9);
  await db.exec("reset role");
  assert.equal(await balance(), beforeYear + 5000);
  assert.equal(year.goldAvailable, true);
  assert.deepEqual(year.goldDays, [180, 365]);
  assert.equal(year.serials.solstice, undefined);
  assert.equal((await regularStatus()).goldPacks, 2);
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
  assert.equal((await regularStatus()).goldPacks, 2);
  await db.exec("reset role");
  await db.query(
    "insert into public.christmas_advent_claims(user_id,day,granted_kind,packs_remaining) values($1,15,'regular_lr',1)",
    [user]
  );
  await db.exec("set role authenticated");
  const stock = await regularStatus();
  assert.equal(stock.goldPacks, 3);
  for (const remaining of [2, 1, 0]) {
    const gold = await openGold();
    assert.equal(gold.length, 5);
    assert.equal(gold[0].rarity, "LR");
    const after = await regularStatus();
    assert.equal(after.goldPacks, remaining);
    assert.equal(after.bonus, stock.bonus);
    assert.deepEqual(after.lrPity, stock.lrPity);
    const login = await rpc("visit");
    assert.equal(login.goldAvailable, remaining === 2);
    assert.deepEqual(login.goldDays, remaining === 2 ? [365] : []);
  }
  await assert.rejects(openGold(), /PACK_NOT_READY/);
  assert.equal((await rpc("claim", finished.day)).granted, false);
  assert.equal((await regularStatus()).goldPacks, 0);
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
  assert.deepEqual(
    gifts.filter(gift => gift.title).map(gift => [gift.day, gift.title]),
    [30, 90, 180, 365].map(day => [day, "login_" + day])
  );
  const decisionPacks = new Map([
    [30, 1],
    [60, 2],
    [90, 2],
    [120, 2],
    [150, 3],
    [180, 4],
    [210, 3],
    [240, 3],
    [270, 3],
    [300, 4],
    [330, 4],
    [365, 5]
  ]);
  assert.deepEqual(
    gifts
      .filter(gift => gift.featured && gift.day >= 330)
      .map(gift => gift.day),
    [330, 365]
  );
  assert.equal(gifts[344].karas, 55);
  assert.equal(gifts[359].karas, 60);
  assert.equal(gifts[363].karas, 300);
  assert.deepEqual(
    gifts.filter(g => g.items.includes("gold_pack")).map(g => g.day),
    [180, 365]
  );
  const banners = new Map([
    [45, "tokyo_rain"],
    [200, "ink_sun"],
    [250, "nebula"]
  ]);
  assert.deepEqual(
    gifts.flatMap(g =>
      g.items
        .filter(id => [...banners.values()].includes(id))
        .map(id => [g.day, id])
    ),
    [...banners]
  );
  assert.equal(gifts[44].featured, true);
  assert.equal(gifts[329].karas, 2600);
  const backs = new Map([
    [60, "eclipse"],
    [105, "capsule_corp"],
    [150, "blood_moon"],
    [270, "hunter_license"],
    [315, "survey_corps"]
  ]);
  assert.deepEqual(
    (
      await db.query(
        "select days, item from public.login_exclusives() where slot='back' order by days"
      )
    ).rows,
    [...backs].map(([days, item]) => ({ days, item }))
  );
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
      day === 365
        ? ["gold_pack", id, "gilded"]
        : day === 180
          ? ["gold_pack", id]
          : [id]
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
    const banner = banners.get(n);
    if (banner) await assert.rejects(wear(banner), /LEGACY_NOT_UNLOCKED/);
    const title = gifts[n - 1].title;
    const equipTitle = async () =>
      (
        await db.query(
          "select public.daily_login_bonus('equip',null,$1) as v",
          [title]
        )
      ).rows[0].v;
    if (title) await assert.rejects(equipTitle(), /TITLE_NOT_UNLOCKED/);
    const paid = await claim();
    if (title) {
      assert.equal(paid.title, title);
      const equipped = await equipTitle();
      assert.equal(equipped.equipped, title);
      assert.deepEqual(equipped.worn, paid.worn);
      assert.equal(equipped.granted, false);
    }
    if (banner) {
      assert.deepEqual(paid.milestones.find(m => m.days === n).items, [banner]);
      if (n === 200) await wear("tokyo_rain");
      if (n === 250) await wear("ink_sun");
      assert.deepEqual((await wear(banner)).worn, [...paid.worn, banner]);
      const removed = await db.query(
        "select public.daily_login_bonus('remove',null,$1) as v",
        [banner]
      );
      assert.deepEqual(removed.rows[0].v.worn, paid.worn);
    }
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
      assert.equal(
        paid.milestones.find(m => m.days === n).items[
          n === 180 || n === 365 ? 1 : 0
        ],
        frame
      );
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
    assert.equal(
      expected.regular,
      (n % 7 === 0 && n <= 357) || [1, 180, 365].includes(n) ? 10 : 0
    );
    assert.equal(expected.packs, decisionPacks.get(n) ?? 0);
    karas += paid.karas;
    regular += paid.regular;
    packs += paid.packs;
    if (n === 29) assert.deepEqual([karas, regular], [1615, 50]);
    if (n === 30) assert.equal(paid.karas, 1000);
    if (n === 90) assert.deepEqual([karas, regular, packs], [7865, 130, 5]);
    if (n === 180) assert.deepEqual([karas, regular, packs], [18985, 270, 14]);
    if (n === 210)
      assert.deepEqual([paid.karas, paid.regular, paid.packs], [1700, 10, 3]);
    if (n === 270) assert.deepEqual([karas, regular, packs], [32755, 400, 23]);
    assert.equal(paid.complete, n === 365);
    assert.equal(paid.goldAvailable, n >= 180);
    assert.deepEqual(
      paid.goldDays,
      n === 365 ? [180, 365] : n >= 180 ? [180] : []
    );
    assert.deepEqual(
      [paid.total, paid.karas, paid.packs, paid.regular],
      [n, expected.karas, expected.packs, expected.regular]
    );
    assert.equal((await claim()).granted, false);
    await db.exec("reset role");
  }
  const final = await balances();
  assert.deepEqual([karas, regular, packs], [51950, 540, 36]);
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

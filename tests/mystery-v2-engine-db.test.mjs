import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const rules = {};
vm.runInNewContext(
  ts.transpileModule(readFileSync("lib/ui/mystery-v2-rules.ts", "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }).outputText,
  { exports: rules }
);
const simulation = {};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL(
        "../app/design-system/mystery-auction-v2/simulation.ts",
        import.meta.url
      ),
      "utf8"
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }
  ).outputText,
  {
    exports: simulation,
    require: name => {
      assert.equal(name, "@/lib/ui/mystery-v2-rules");
      return rules;
    }
  }
);

test("Mystery V2 uses 70/25/5 editions and rolls SSR only after missing LR", () => {
  assert.equal(simulation.durationSeconds, 9 * 3600);
  assert.deepEqual([...simulation.clues], [16200, 7200]);
  assert.deepEqual([0, 0.6999, 0.7, 0.9499, 0.95].map(simulation.pickEdition), [
    "classic",
    "classic",
    "premium",
    "premium",
    "legendary"
  ]);
  for (const [edition, count, lr, ssr, minimum] of [
    ["classic", 5, 1.5, 4, "R"],
    ["classic", 19, 3, 4, "R"],
    ["classic", 20, 5, 6, "R"],
    ["premium", 19, 7, 8, "SR"],
    ["premium", 20, 10, 12, "SR"],
    ["premium", 30, 15, 16, "SR"],
    ["premium", 50, 25, 19, "SR"],
    ["premium", 75, 25, 21, "SR"],
    ["classic", 100, 15.102, 100, "SSR"],
    ["premium", 100, 25, 100, "SSR"]
  ]) {
    const rates = simulation.odds({ edition, count, misses: 0 });
    assert.equal(rates.lr, lr);
    assert.equal(rates.ssrIfNotLr, ssr);
    const draw = (first, second) =>
      simulation.drawCard(rates, [first, 0, second, 0, 0.99, 0]).rarity;
    assert.equal(draw(lr / 100 - 0.0001, 0), "LR");
    assert.equal(draw(lr / 100, ssr / 100 - 0.0001), "SSR");
    if (ssr < 100) assert.equal(draw(lr / 100, ssr / 100), minimum);
  }
});

test("Classic re-rolls only R/SR and preserves its full LR chance at 100", () => {
  for (const [count, r, sr, ssr, lr, wind] of [
    [0, 60, 35.04, 3.96, 1, 0],
    [5, 55, 39.56, 3.94, 1.5, 0],
    [10, 50, 44.08, 3.92, 2, 0],
    [15, 40, 53.12, 3.88, 3, 0],
    [29, 30, 59.3, 5.7, 5, 0],
    [30, 18, 59.832, 12.006, 10.162, 10],
    [50, 0, 72.7936, 12.7248, 14.4816, 12],
    [75, 0, 70.312, 14.586, 15.102, 15],
    [100, 0, 0, 84.898, 15.102, 0]
  ]) {
    const rates = simulation.odds({ edition: "classic", count });
    assert.deepEqual(
      [rates.r, rates.sr, rates.ssr, rates.lr, rates.secondWind],
      [r, sr, ssr, lr, wind]
    );
    if (!wind) continue;
    const from = r > 0 ? "R" : "SR";
    const draw = (trigger, upgrade, low = 0) =>
      simulation.drawCard(rates, [0.99, 0, 0.99, low, trigger, upgrade]);
    assert.equal(draw(wind / 100, 0).rarity, from);
    assert.equal(draw(wind / 100, 0).secondWindFrom, null);
    assert.equal(draw(wind / 100 - 0.0001, 0.7499).rarity, "SSR");
    assert.equal(draw(0, 0.75).rarity, "LR");
    assert.equal(draw(0, 0.75).shiny, false);
    assert.equal(draw(0, 0).secondWindFrom, from);
    assert.equal(draw(0, 0, 0.99).secondWindFrom, "SR");
    // Effective LR must not be used as the direct roll before Second Wind.
    assert.equal(
      simulation.drawCard(rates, [rates.baseLr / 100, 0, 0, 0, 0, 0.99]).rarity,
      "SSR"
    );
  }
});

test("Mystery V2 server, escrow, reveal and 48-hour decision", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const one = async (...args) => (await rows(...args))[0];
  const value = async (...args) => Object.values(await one(...args))[0];
  const call = async (player, sql, ...params) => {
    await rows("select set_config('request.jwt.claim.sub',$1,false)", player);
    await db.exec("set role authenticated");
    try {
      return await value("select public." + sql, ...params);
    } finally {
      await db.exec("reset role");
    }
  };
  await t.test(
    "all thresholds and Shiny tiers match the simulator",
    async () => {
      assert.equal(
        await value(
          "select mystery_v2_enabled from public.event_runtime_config"
        ),
        false
      );
      const rules =
        await rows(`select kind,n,miss,public.mystery_v2_rates(kind,n,miss) rates
      from unnest(array['classic','premium','legendary']) kind
      cross join unnest(array[0,4,5,9,10,14,15,19,20,29,30,49,50,74,75,99,100,101]) n
      cross join generate_series(0,20) miss`);
      for (const { kind, n, miss, rates } of rules) {
        const expected = simulation.odds({
          edition: kind,
          count: n,
          misses: miss
        });
        assert.deepEqual(rates, { ...expected, special: n >= 100 });
        if (n >= 100)
          assert.ok(
            ["SSR", "LR"].includes(
              simulation.drawCard(expected, [0.999, 0.999, 0.999, 0, 0.999, 0])
                .rarity
            )
          );
      }
    }
  );
  const bidders = (
    await rows(`insert into auth.users(id,raw_user_meta_data)
    select gen_random_uuid(),jsonb_build_object('pseudo','VTwo'||i) from generate_series(1,101) i returning id`)
  ).map(u => u.id);
  const [winner, other] = bidders;
  await db.exec(`
    update public.user_profiles set karas_balance=10000;
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
    select 'v2-'||tier||i,'Prize '||tier||i,'Anime','Series',tier::public.card_rarity,
      'https://example.test/card.png','test',i=3
      from unnest(array['R','SR','SSR','LR']) tier cross join generate_series(1,3) i;
    update public.event_runtime_config set enabled=true,mystery_v2_enabled=true;
    do $$begin execute replace(pg_get_functiondef('public.create_daily_mystery_auction()'::regprocedure),
      'clock_timestamp()','''2099-01-08 11:00+00''::timestamptz');end$$;
    select public.create_daily_mystery_auction();
    select public.create_daily_mystery_auction();
  `);
  const detail = (id, player = other) => call(player, "get_auction($1)", id);
  const history = player => call(player, "list_mystery_auction_history_page()");
  const pending = player => call(player, "my_pending_mystery_choices()");
  const notice = async (id, player = winner) => {
    const feed = await call(player, "list_notifications(30,true)");
    const matches = feed.items.filter(
      n => n.type === "mystery_auction_result" && n.referenceId === id
    );
    assert.equal(matches.length, 1);
    const [item] = matches;
    const badge = await call(player, "get_notification_badge()");
    const change = badge.changes.find(n => n.id === item.id);
    assert.equal(change.mysteryResult, item.mysteryResult);
    const push = await value(
      "select public.get_push_notification($1,$2)",
      item.id,
      item.createdAt
    );
    assert.equal(push.userId, player);
    assert.equal(push.notification.mysteryResult, item.mysteryResult);
    assert.equal(push.notification.cardName, item.cardName);
    return item;
  };
  const choose = (id, index, player = winner) =>
    call(player, "choose_mystery_card($1,$2)", id, index);
  const balance = player =>
    value(
      "select karas_balance from public.user_profiles where user_id=$1",
      player
    );
  const copies = () =>
    value(
      "select count(*)::int from public.user_cards where user_id=$1",
      winner
    );
  const streak = () =>
    value("select mystery_shiny_misses from public.event_runtime_config");
  const current = await value(
    "select auction_id from public.mystery_v2_rounds"
  );
  assert.equal(
    await value("select count(*)::int from public.mystery_v2_rounds"),
    1
  );
  const live = await detail(current);
  await t.test(
    "one Paris noon opening, 21:00 close and next noon across DST",
    async () => {
      const sale = await one(
        "select created_at,ends_at,duration_minutes,mystery_slot from public.auctions where id=$1",
        current
      );
      assert.equal(sale.mystery_slot, 12);
      assert.equal(sale.duration_minutes, 540);
      assert.equal(sale.created_at.toISOString(), "2099-01-08T11:00:00.000Z");
      assert.equal(sale.ends_at.toISOString(), "2099-01-08T20:00:00.000Z");
      const event = await call(other, "get_mystery_auction_event()");
      assert.equal(event.daily, true);
      assert.equal(
        Date.parse(event.nextStartsAt),
        (
          await value(
            "select next_start from public.mystery_auction_window(statement_timestamp())"
          )
        ).getTime()
      );
      for (const [stamp, active, next] of [
        ["2026-03-28 21:00", false, "2026-03-29T10:00:00Z"],
        ["2026-03-29 11:59:59", false, "2026-03-29T10:00:00Z"],
        ["2026-03-29 12:00", true, "2026-03-30T10:00:00Z"],
        ["2026-10-24 20:59:59", true, "2026-10-25T11:00:00Z"],
        ["2026-10-25 01:00", false, "2026-10-25T11:00:00Z"],
        ["2026-10-25 20:00", true, "2026-10-26T11:00:00Z"]
      ]) {
        const window = await one(
          `select slot, next_start, stamp >= starts and stamp < finishes as active,
            extract(epoch from finishes-starts)::int as seconds
         from (select $1::timestamp at time zone 'Europe/Paris' stamp) t,
              public.mystery_auction_window(stamp)`,
          stamp
        );
        assert.equal(window.slot, 12);
        assert.equal(window.seconds, simulation.durationSeconds);
        assert.equal(window.active, active, stamp);
        assert.equal(window.next_start.getTime(), Date.parse(next), stamp);
      }
    }
  );
  assert.equal(live.card, null);
  assert.equal(live.mysteryV2.category, null);
  assert.equal(live.mysteryV2.license, null);
  assert.equal(live.mysteryV2.options, null);
  assert.equal(live.mysteryV2.participants, 0);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.exec("select * from public.mystery_v2_rounds"),
    /permission denied/
  );
  await db.exec("reset role");
  const chat = player => call(player, "get_auction_chat($1)", current);
  assert.equal((await chat(winner)).canPost, false);
  await assert.rejects(
    call(
      winner,
      "send_auction_chat_message($1,$2,$3)",
      current,
      "Before bidding",
      null
    ),
    /CHAT_PARTICIPANTS_ONLY/
  );
  await call(other, "place_bid($1,60)", current);
  await call(winner, "place_bid($1,70)", current);
  assert.equal((await chat(winner)).canPost, true);
  await call(
    winner,
    "send_auction_chat_message($1,$2,$3)",
    current,
    "Mystery V2",
    null
  );
  assert.equal((await chat(other)).messages[0].message, "Mystery V2");
  assert.equal(await balance(other), 10000);
  assert.equal(await balance(winner), 9930);
  assert.equal((await detail(current)).mysteryV2.participants, 2);
  let day = 0;
  async function create(kind, misses = 0) {
    await rows(
      "update public.event_runtime_config set mystery_shiny_misses=$1",
      misses
    );
    const id = await value(
      `insert into public.auctions(is_mystery,mystery_day,starting_price,current_price,duration_minutes,ends_at,buyer_id)
      values(true,date '2098-01-01'+$1::int,50,2000,540,now()+interval '2 hours',$2) returning id`,
      ++day,
      winner
    );
    await rows("select public.open_mystery_v2($1)", id);
    await rows(
      "update public.mystery_v2_rounds set edition=$1 where auction_id=$2",
      kind,
      id
    );
    return id;
  }
  async function close(id, n, seed = true) {
    if (n && seed)
      await rows(
        `insert into public.bids(auction_id,bidder_id,amount)
      select $1,player,80+10*i from unnest($2::uuid[]) with ordinality as b(player,i)`,
        id,
        [...bidders.slice(0, n), winner]
      );
    const live = await detail(id);
    assert.equal(live.mysteryV2.participants, n);
    assert.equal(live.mysteryV2.secondWindFrom, null);
    // Parse the decimal fraction directly, avoiding a second rounding for 15.102%.
    assert.equal(live.mysteryLrChance, Number(`${live.mysteryV2.rates.lr}e-2`));
    await rows(
      "update public.auctions set ends_at=now()-interval '1 minute' where id=$1",
      id
    );
    await db.exec(
      "select public.settle_expired_auctions();select public.settle_expired_auctions()"
    );
    return detail(id);
  }
  await t.test(
    "100 people, including repeat bids, only winner can claim once",
    async () => {
      const result = await close(current, 100);
      assert.equal(result.status, "sold");
      assert.equal((await chat(other)).messages[0].message, "Mystery V2");
      assert.equal((await chat(winner)).canPost, false);
      await assert.rejects(
        call(
          winner,
          "send_auction_chat_message($1,$2,$3)",
          current,
          "After close",
          null
        ),
        /AUCTION_CLOSED/
      );
      assert.equal(result.card, null);
      assert.equal(result.buyerId, winner);
      assert.equal((await detail(current, winner)).buyerId, winner);
      assert.equal(
        (await call(other, "get_mystery_auction_event()")).auction.mysteryV2
          .participants,
        100
      );
      assert.equal(await copies(), 0);
      const { options, deadline, participants } = result.mysteryV2;
      assert.equal(participants, 100);
      assert.equal(result.mysteryV2.secondWindFrom, null);
      assert.ok(
        Math.abs(Date.parse(deadline) - Date.now() - 48 * 3600000) < 60000
      );
      assert.equal(options.length, 2);
      assert.notEqual(options[0].id, options[1].id);
      assert.equal(options[0].rarity, options[1].rarity);
      assert.ok(["LR", "SSR"].includes(options[0].rarity));
      assert.equal(options[0].anime, options[1].anime);
      assert.ok(options.every(c => !c.name.endsWith("3")));
      assert.equal("fallback" in result.mysteryV2, false);
      assert.equal((await pending(other)).length, 0);
      assert.deepEqual((await pending(winner))[0].options, options);
      const request = await notice(current);
      assert.equal(request.mysteryResult, "choice");
      assert.equal(request.cardName, null);
      assert.equal((await notice(current, other)).mysteryResult, undefined);
      await assert.rejects(
        choose(current, 0, other),
        /MYSTERY_CHOICE_UNAVAILABLE/
      );
      await assert.rejects(choose(current, 2), /INVALID_MYSTERY_CHOICE/);
      assert.equal((await history(other)).items.length, 0);
      assert.equal((await history(winner)).items.length, 0);
      // Losing an account after closing must not change the awarded frame.
      await rows(
        "delete from public.bids where auction_id=$1 and bidder_id=$2",
        current,
        other
      );
      await rows(
        "update public.event_runtime_config set mystery_v2_enabled=false"
      );
      assert.equal(await choose(current, 1), 1);
      await rows(
        "update public.event_runtime_config set mystery_v2_enabled=true"
      );
      assert.equal(await choose(current, 0), 1);
      const final = await detail(current);
      assert.equal(final.card.id, options[1].id);
      const award = (await history(other)).items[0];
      assert.equal(award.special, true);
      assert.equal(award.card.mysteryEdition.participants, 100);
      assert.equal(award.amount, final.amount);
      assert.equal(final.card.mysteryEdition.participants, 100);
      assert.equal(final.mysteryV2.automatic, false);
      const receipt = await notice(current);
      assert.equal(receipt.id, request.id);
      assert.equal(receipt.createdAt, request.createdAt);
      assert.equal(receipt.mysteryResult, "won");
      assert.ok(receipt.readAt);
      assert.equal(receipt.cardName, options[1].name);
      assert.equal((await notice(current, other)).mysteryResult, undefined);
      assert.equal((await pending(winner)).length, 0);
      assert.equal((await history(other)).items[0].card.id, options[1].id);
      assert.equal(await balance(winner), 9930);
      assert.equal(await copies(), 1);
    }
  );
  await t.test(
    "revealed winners expose only their public identity and current PRO badge",
    async () => {
      const award = async viewer => (await history(viewer)).items[0];
      const avatarUrl = "https://example.test/winner.png";
      const profile = {
        name: "VTwo1",
        avatarUrl,
        mine: false,
        proMonths: null,
        proStreak: null,
        proBadgeMonth: null,
        proBadgeOverride: null
      };
      await db.exec("begin");
      try {
        await rows(
          "insert into public.profile_media_assets(path,user_id,purpose,mime_type,animated,public_url) values($1,$2,'avatar','image/png',false,$3)",
          `${winner}/winner.png`,
          winner,
          avatarUrl
        );
        await rows(
          "update public.user_profiles set avatar_url=$2 where user_id=$1",
          winner,
          avatarUrl
        );
        const item = await award(other);
        assert.deepEqual(item.winner, profile);
        assert.ok(!JSON.stringify(item).includes(winner));
        assert.deepEqual((await award(winner)).winner, {
          ...profile,
          mine: true
        });
        await rows(
          "insert into public.pro_access_grants(user_id,reason) values ($1,'history fixture')",
          winner
        );
        await rows(
          "insert into public.admin_users(user_id) values ($1)",
          winner
        );
        await call(winner, "equip_pro_badge(12)");
        assert.deepEqual((await award(other)).winner, {
          ...profile,
          proMonths: 0,
          proStreak: 0,
          proBadgeMonth: 12,
          proBadgeOverride: true
        });
        await rows(
          "update public.pro_access_grants set expires_at=now()-interval '1 day' where user_id=$1",
          winner
        );
        assert.deepEqual((await award(other)).winner, profile);
        await rows(
          "update public.auctions set buyer_id=null where id=$1",
          current
        );
        const anonymous = await award(other);
        assert.equal(anonymous.id, current);
        assert.equal(anonymous.winner, null);
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "74 immediate, 75 automatic, legendary streak advances only at closing",
    async () => {
      const singleId = await create("classic", 15);
      const single = await close(singleId, 74);
      assert.ok(single.card);
      assert.equal((await notice(singleId)).mysteryResult, "won");
      assert.equal(single.mysteryV2.options, null);
      assert.equal(await streak(), 15);
      const id = await create("legendary", 20);
      const { mysteryV2 } = await close(id, 75);
      assert.ok(mysteryV2.options.every(c => c.shiny && c.rarity === "LR"));
      assert.equal(await streak(), 0);
      assert.equal(await copies(), 2);
      assert.equal(
        await value(
          "select count(*)::int from cron.job where active and command='select public.expire_mystery_choices();'"
        ),
        1
      );
      const initial = await notice(id);
      const spectator = await notice(id, other);
      await call(winner, "mark_notification_read($1)", initial.id);
      await db.exec("select public.expire_mystery_choices()");
      assert.equal(await copies(), 2);
      assert.ok((await notice(id)).readAt);
      await rows(
        "update public.mystery_v2_rounds set deadline=now()+interval '6 hours' where auction_id=$1",
        id
      );
      await db.exec("select public.expire_mystery_choices()");
      const reminder = await notice(id);
      assert.equal(reminder.id, initial.id);
      assert.equal(reminder.mysteryResult, "reminder");
      assert.equal(reminder.readAt, null);
      assert.notEqual(reminder.createdAt, initial.createdAt);
      assert.equal(
        await value(
          "select public.get_push_notification($1,$2)",
          initial.id,
          initial.createdAt
        ),
        null
      );
      await call(winner, "mark_notification_read($1)", reminder.id);
      await db.exec("select public.expire_mystery_choices()");
      const repeated = await notice(id);
      assert.equal(repeated.createdAt, reminder.createdAt);
      assert.ok(repeated.readAt);
      assert.deepEqual(await notice(id, other), spectator);
      await rows(
        "update public.mystery_v2_rounds set deadline=now()-interval '1 second',fallback=0 where auction_id=$1",
        id
      );
      await db.exec(
        "select public.expire_mystery_choices();select public.expire_mystery_choices()"
      );
      assert.equal(await choose(id, 1), 0);
      const final = await detail(id);
      assert.equal(final.card.id, mysteryV2.options[0].id);
      assert.equal(final.card.mysteryEdition, undefined);
      assert.equal(final.mysteryV2.automatic, true);
      const awarded = await notice(id);
      assert.equal(awarded.id, initial.id);
      assert.equal(awarded.readAt, null);
      assert.equal(awarded.mysteryResult, "automatic");
      assert.notEqual(awarded.createdAt, reminder.createdAt);
      assert.equal(awarded.cardName, final.card.name);
      const participant = await notice(id, other);
      assert.equal(participant.mysteryResult, undefined);
      assert.equal(participant.createdAt, spectator.createdAt);
      assert.equal(participant.cardName, final.card.name);
      assert.equal(await copies(), 3);
      assert.equal(await streak(), 0);
    }
  );
  await t.test(
    "late selection cannot override the fallback, even before cron",
    async () => {
      const id = await create("premium", 18);
      await close(id, 99);
      await rows(
        "update public.mystery_v2_rounds set deadline=now()-interval '1 second',fallback=1 where auction_id=$1",
        id
      );
      assert.equal(await choose(id, 0), 1);
      assert.equal((await detail(id)).mysteryV2.automatic, true);
      assert.equal(await streak(), 18);
      assert.equal(await copies(), 4);
    }
  );
  await t.test(
    "no bidder means no mint and no consumed guarantee",
    async () => {
      const id = await create("legendary", 20);
      await rows("update public.auctions set buyer_id=null where id=$1", id);
      assert.equal((await close(id, 0)).status, "expired");
      assert.equal(await streak(), 20);
      assert.equal(await copies(), 4);
    }
  );

  await t.test(
    "the event can be turned off without invalidating pending choices",
    async () => {
      const first = await create("premium", 18);
      const second = await create("classic", 18);
      await close(first, 75);
      await close(second, 100);
      await db.exec(
        "update public.event_runtime_config set mystery_v2_enabled=false"
      );
      assert.equal((await pending(winner)).length, 2);
      await choose(first, 1);
      assert.equal((await pending(winner))[0].id, second);
      await choose(second, 0);
      assert.equal((await pending(winner)).length, 0);
      assert.equal(await copies(), 6);
      await db.exec(
        "update public.event_runtime_config set mystery_v2_enabled=true"
      );
    }
  );
  await t.test(
    "Second Wind upgrades the whole draw once and only awards the final tier",
    async () => {
      // These seeds control the actual PostgreSQL rolls, including R vs SR.
      const single = await create("classic", 8);
      await db.exec("select setseed(0.625)");
      const one = await close(single, 30);
      assert.equal(one.mysteryV2.secondWindFrom, "R");
      assert.equal(one.card.rarity, "SSR");
      assert.equal(await copies(), 7);
      const double = await create("classic", 8);
      await db.exec("select setseed(0.455)");
      const pair = await close(double, 75);
      assert.equal(pair.mysteryV2.secondWindFrom, "SR");
      assert.deepEqual(
        pair.mysteryV2.options.map(c => c.rarity),
        ["LR", "LR"]
      );
      assert.ok(pair.mysteryV2.options.every(c => !c.shiny));
      assert.equal(await copies(), 7);
      await choose(double, 1);
      const settled = await detail(double);
      assert.equal(settled.card.id, pair.mysteryV2.options[1].id);
      assert.equal(settled.mysteryV2.secondWindFrom, "SR");
      assert.equal(await copies(), 8);
      assert.equal(await streak(), 8);
    }
  );
  await t.test(
    "Classic requires two eligible SR cards in the same clue pool",
    async () => {
      await db.exec("begin");
      try {
        await db.exec(`
          update public.cards set event_only=true where source_id='v2-SR2';
          select setseed(0.455);
        `);
        await assert.rejects(
          create("classic"),
          /MYSTERY_V2_NO_ELIGIBLE_LICENSE/
        );
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "removed eligible pool refunds escrow once without burning the Shiny guarantee",
    async () => {
      const id = await create("legendary", 20);
      const before = await balance(other);
      await call(other, "place_bid($1,2050)", id);
      assert.equal(await balance(other), before - 2050);
      await db.exec(
        "update public.cards set event_only=true where rarete_base='LR' and source='test'"
      );
      const result = await close(id, 1, false);
      assert.equal(result.status, "expired");
      assert.equal(await balance(other), before);
      assert.equal(await streak(), 20);
    }
  );
});

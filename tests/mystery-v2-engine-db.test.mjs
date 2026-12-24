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

test("Mystery V2 uses 80/17/3 editions and rolls SSR only after missing LR", () => {
  assert.deepEqual([0, 0.7999, 0.8, 0.9699, 0.97].map(simulation.pickEdition), [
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
    ["classic", 100, 12, 100, "SSR"],
    ["premium", 100, 25, 100, "SSR"]
  ]) {
    const rates = simulation.odds({ edition, count, misses: 0 });
    assert.equal(rates.lr, lr);
    assert.equal(rates.ssrIfNotLr, ssr);
    const draw = (first, second) =>
      simulation.drawCard(rates, [first, 0, second]).rarity;
    assert.equal(draw(lr / 100 - 0.0001, 0), "LR");
    assert.equal(draw(lr / 100, ssr / 100 - 0.0001), "SSR");
    if (ssr < 100) assert.equal(draw(lr / 100, ssr / 100), minimum);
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
              simulation.drawCard(expected, [0.999, 0.999, 0.999]).rarity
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
  const pending = player => call(player, "my_pending_mystery_choices()");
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
      values(true,date '2098-01-01'+$1::int,50,2000,900,now()+interval '2 hours',$2) returning id`,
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
    assert.equal(live.mysteryLrChance, live.mysteryV2.rates.lr / 100);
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
      await assert.rejects(
        choose(current, 0, other),
        /MYSTERY_CHOICE_UNAVAILABLE/
      );
      await assert.rejects(choose(current, 2), /INVALID_MYSTERY_CHOICE/);
      assert.equal(
        (await call(other, "list_mystery_auction_history_page()")).items.length,
        0
      );
      // Losing an account after closing must not change the awarded frame.
      await rows(
        "delete from public.bids where auction_id=$1 and bidder_id=$2",
        current,
        other
      );
      assert.equal(await choose(current, 1), 1);
      assert.equal(await choose(current, 0), 1);
      const final = await detail(current);
      assert.equal(final.card.id, options[1].id);
      const award = (await call(other, "list_mystery_auction_history_page()"))
        .items[0];
      assert.equal(award.special, true);
      assert.equal(award.amount, final.amount);
      assert.equal(final.card.mysteryEdition.participants, 100);
      assert.equal(final.mysteryV2.automatic, false);
      assert.equal((await pending(winner)).length, 0);
      assert.equal(
        (await call(other, "list_mystery_auction_history_page()")).items[0].card
          .id,
        options[1].id
      );
      assert.equal(await balance(winner), 9930);
      assert.equal(await copies(), 1);
    }
  );
  await t.test(
    "74 immediate, 75 automatic, legendary streak advances only at closing",
    async () => {
      const single = await close(await create("classic", 15), 74);
      assert.ok(single.card);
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
      await db.exec("select public.expire_mystery_choices()");
      assert.equal(await copies(), 2);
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

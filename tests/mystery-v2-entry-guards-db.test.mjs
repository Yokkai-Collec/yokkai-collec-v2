import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Mystery V2 entry guards survive suspensions, shutdown and a delayed opener", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const value = async (...args) => Object.values((await rows(...args))[0])[0];
  const paris = (day, time) => `2099-07-${day}T${time}+02:00`;
  const at = (day, time) =>
    value("select set_config('test.clock',$1,false)", paris(day, time));
  // Only virtualize time inside this isolated replay. Exercise the installed
  // suspension trigger, settlement path and authenticated RPCs end to end.
  await db.exec(`
    alter table auth.users add column banned_until timestamptz;
    do $$
    declare fn regprocedure;
    begin
      foreach fn in array array['public.create_daily_mystery_auction()'::regprocedure,
        'public.place_bid(uuid,integer)'::regprocedure,
        'public.release_banned_auctions(uuid)'::regprocedure,
        'public.finish_mystery_v2(uuid)'::regprocedure,
        'public.settle_expired_auctions()'::regprocedure]
      loop
        execute replace(pg_get_functiondef(fn),'clock_timestamp()',
          'current_setting(''test.clock'')::timestamptz');
      end loop;
    end $$;
    update public.event_runtime_config set enabled=true,mystery_v2_enabled=true;
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
      select 'prize-'||tier||i,'Prize '||tier||i,'Anime','Series',tier::public.card_rarity,
        'https://example.test/card.png','test',false
        from unnest(array['R','SR','SSR','LR']) tier cross join generate_series(1,2) i;
  `);
  const [a, b, leader, late] = (
    await rows(`insert into auth.users(id,raw_user_meta_data)
      select gen_random_uuid(),jsonb_build_object('pseudo','Bidder'||i)
        from generate_series(1,4) i returning id`)
  ).map(row => row.id);
  await db.exec("update public.user_profiles set karas_balance=10000");
  const open = () => db.exec("select public.create_daily_mystery_auction()");
  const active = () =>
    value(
      "select id from public.auctions where is_mystery and status='active'"
    );
  const balance = player =>
    value(
      "select karas_balance from public.user_profiles where user_id=$1",
      player
    );
  const call = async (player, sql, ...args) => {
    await rows("select set_config('request.jwt.claim.sub',$1,false)", player);
    await db.exec("set role authenticated");
    try {
      return await value("select public." + sql, ...args);
    } finally {
      await db.exec("reset role");
    }
  };
  const ban = player =>
    rows("update auth.users set banned_until='infinity' where id=$1", player);

  await t.test(
    "a late start cannot create or announce an unjoinable V2",
    async () => {
      for (const time of ["20:55:00", "20:57:00", "20:59:59"]) {
        await at(10, time);
        await open();
      }
      assert.equal(await value("select count(*)::int from public.auctions"), 0);
      assert.equal(
        await value(
          "select count(*)::int from public.notifications where type='mystery_auction_started'"
        ),
        0
      );
    }
  );

  await at(11, "20:54:50");
  await open();
  const round = await active();
  const bid = (player, amount) =>
    call(player, "place_bid($1,$2)", round, amount);
  const detail = player => call(player, "get_auction($1)", round);
  await bid(a, 60);
  await t.test(
    "the global switch stops debits, the next version switch does not",
    async () => {
      await db.exec(
        "update public.event_runtime_config set enabled=false,mystery_v2_enabled=false"
      );
      await assert.rejects(bid(b, 70), /AUCTION_CLOSED/);
      assert.equal(await balance(b), 10000);
      assert.equal(await balance(a), 9940);
      await db.exec("update public.event_runtime_config set enabled=true");
      const saved = await detail(a);
      assert.equal(saved.bids, 1);
      assert.equal(saved.buyerId, a);
      assert.equal(saved.amount, 60);
      await bid(b, 70);
      assert.equal(await balance(a), 10000);
      assert.equal(await balance(b), 9930);
    }
  );

  await t.test(
    "a suspended leader cannot remove or charge the other finalists",
    async () => {
      await bid(leader, 80);
      await bid(a, 90);
      await at(11, "20:59:45");
      await bid(leader, 100);
      await at(11, "21:00:40");
      await ban(leader);
      const reset = await detail(b);
      assert.equal(reset.buyerId, null);
      assert.equal(reset.amount, 50);
      assert.equal(reset.hasBid, true);
      assert.equal(reset.mysteryV2.participants, 2);
      assert.equal(reset.bids, 3);
      assert.deepEqual(
        reset.history.map(bid => bid.amount).sort((a, b) => a - b),
        [60, 70, 90]
      );
      assert.equal(Date.parse(reset.endsAt), Date.parse(paris(11, "21:01:40")));
      for (const player of [a, b, leader])
        assert.equal(await balance(player), 10000);
      await assert.rejects(bid(late, 60), /MYSTERY_PARTICIPATION_CLOSED/);
      await assert.rejects(bid(leader, 60), /ACCOUNT_BANNED/);
      await at(11, "21:00:55");
      await bid(b, 60);
      await at(11, "21:01:55");
      const sold = await call(late, "finish_mystery_v2($1)", round);
      assert.equal(sold.status, "sold");
      assert.equal(sold.buyerId, b);
      assert.equal(sold.mysteryV2.participants, 2);
      assert.equal(await balance(b), 9940);
      assert.equal(await balance(a), 10000);
      assert.equal(await balance(leader), 10000);
    }
  );

  await t.test(
    "V1 still opens its evening slot and resets normally",
    async () => {
      await at(12, "20:57:00");
      await open();
      const legacy = await active();
      assert.equal(
        (await call(a, "get_auction($1)", legacy)).mysteryV2,
        undefined
      );
      await call(a, "place_bid($1,$2)", legacy, 60);
      await call(late, "place_bid($1,$2)", legacy, 70);
      await ban(late);
      const reset = await call(a, "get_auction($1)", legacy);
      assert.equal(reset.bids, 0);
      assert.equal(reset.buyerId, null);
      assert.equal(reset.amount, 50);
      assert.equal(await balance(late), 10000);
    }
  );
});

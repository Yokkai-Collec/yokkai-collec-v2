import test from "node:test";
import assert from "node:assert/strict";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Mystery V2 freezes entries at 20:55 Paris and settles 60s after the last change of leader", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async (sql, ...args) => (await db.query(sql, args)).rows;
  const value = async (...args) => Object.values((await rows(...args))[0])[0];
  const firstDay = "2099-07-08";
  const paris = (time, day = firstDay) => day + "T" + time + "+02:00";
  const at = (time, day) =>
    value("select set_config('test.mystery_clock',$1,false)", paris(time, day));
  // Freeze the clocks only inside the disposable database. Keep the actual
  // bid, settlement and reveal logic, including the authenticated RPC boundary.
  await db.exec(`
    do $$
    declare fn regprocedure;
    begin
      foreach fn in array array['public.place_bid(uuid,integer)'::regprocedure,
        'public.mystery_v2_payload(uuid)'::regprocedure,
        'public.finish_mystery_v2(uuid)'::regprocedure,
        'public.close_mystery_v2(uuid)'::regprocedure,
        'public.settle_expired_auctions()'::regprocedure]
      loop
        execute replace(replace(pg_get_functiondef(fn),'clock_timestamp()',
          'current_setting(''test.mystery_clock'')::timestamptz'),'statement_timestamp()',
          'current_setting(''test.mystery_clock'')::timestamptz');
      end loop;
    end $$;
    update public.event_runtime_config set enabled=true,mystery_v2_enabled=true;
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
      select 'prize-'||tier||i,'Prize '||tier||i,'Anime','Series',tier::public.card_rarity,
        'https://example.test/card.png','test',false
        from unnest(array['R','SR','SSR','LR']) tier cross join generate_series(1,2) i;
  `);
  const [a, b, late] = (
    await rows(`insert into auth.users(id,raw_user_meta_data)
      select gen_random_uuid(),jsonb_build_object('pseudo','Finalist'||i)
        from generate_series(1,3) i returning id`)
  ).map(row => row.id);
  await db.exec("update public.user_profiles set karas_balance=10000");
  const open = async (day, v2 = true) => {
    const round = await value(
      `insert into public.auctions(is_mystery,mystery_day,mystery_slot,
        starting_price,current_price,duration_minutes,created_at,ends_at)
        values(true,$1,12,50,50,$2,$3,$4) returning id`,
      day,
      v2 ? 540 : 420,
      paris("12:00:00", day),
      paris(v2 ? "21:00:00" : "19:00:00", day)
    );
    if (v2) await rows("select public.open_mystery_v2($1)", round);
    return round;
  };
  const id = await open(firstDay);
  const call = async (player, sql, ...args) => {
    await rows("select set_config('request.jwt.claim.sub',$1,false)", player);
    await db.exec("set role authenticated");
    try {
      return await value("select public." + sql, ...args);
    } finally {
      await db.exec("reset role");
    }
  };
  const bid = (player, amount, round = id) =>
    call(player, "place_bid($1,$2)", round, amount);
  const finish = (player, round = id) =>
    call(player, "finish_mystery_v2($1)", round);
  const copies = player =>
    value(
      "select count(*)::int from public.user_cards where user_id=$1",
      player
    );
  const sale = async player =>
    (await call(player, "get_mystery_auction_event()")).auction;
  const settle = () => db.exec("select public.settle_expired_auctions()");
  const until = (data, time) =>
    assert.equal(Date.parse(data.endsAt), Date.parse(paris(time)));

  await at("20:54:50");
  until(await bid(a, 60), "21:00:00");
  await at("20:54:59.999");
  until(await bid(b, 70), "21:00:00");
  await at("20:55:00");
  await assert.rejects(bid(late, 80), /MYSTERY_PARTICIPATION_CLOSED/);
  assert.equal((await sale(late)).balance, 10000);
  assert.equal((await sale(late)).hasBid, false);
  assert.equal((await sale(a)).hasBid, true);
  until(await bid(a, 80), "21:00:00");
  await at("20:59:00");
  until(await bid(b, 90), "21:00:00");
  await at("20:59:50");
  until(await bid(a, 100), "21:00:50");
  await at("21:00:00");
  await settle();
  const live = await sale(b);
  assert.deepEqual(await finish(b), live);
  assert.equal(live.status, "active");
  assert.equal(Date.parse(live.serverNow), Date.parse(paris("21:00:00")));
  assert.equal(live.mysteryV2.shinyMisses, 0);
  assert.equal(live.mysteryV2.nextShinyMisses, 0);
  assert.equal(live.card, null);
  assert.equal(live.mysteryV2.options, null);
  assert.equal(live.mysteryV2.participants, 2);
  assert.equal(live.mysteryV2.license, "Series");
  assert.equal(
    Date.parse(live.mysteryV2.scheduledEndsAt),
    Date.parse(paris("21:00:00"))
  );
  await assert.rejects(bid(late, 110), /MYSTERY_PARTICIPATION_CLOSED/);
  await assert.rejects(bid(b, 105), /BID_TOO_LOW/);
  await assert.rejects(bid(b, 10010), /INSUFFICIENT_KARAS/);
  await assert.rejects(bid(a, 105), /BID_TOO_LOW/);
  await assert.rejects(bid(a, 10010), /INSUFFICIENT_KARAS/);
  assert.equal((await sale(a)).balance, 9900);
  until(await bid(a, 110), "21:00:50");
  const raised = await sale(a);
  until(raised, "21:00:50");
  assert.equal(raised.buyerId, a);
  assert.equal(raised.balance, 9890);
  assert.equal(raised.amount, 110);
  assert.equal(raised.bids, live.bids + 1);
  assert.equal(raised.mysteryV2.participants, 2);
  assert.equal(raised.history[0].mine, true);
  assert.equal(raised.history[0].amount, 110);
  await assert.rejects(bid(a, 110), /BID_TOO_LOW/);

  await at("21:00:30");
  until(await bid(b, 120), "21:01:30");
  assert.equal((await sale(a)).balance, 10000);
  await at("21:01:10");
  until(await bid(a, 130), "21:02:10");
  await at("21:02:09.999");
  assert.equal((await finish(late)).status, "active");
  await settle();
  assert.equal((await sale(b)).status, "active");
  await at("21:02:10");
  await assert.rejects(bid(b, 140), /AUCTION_CLOSED/);
  await assert.rejects(bid(a, 140), /AUCTION_CLOSED/);
  await settle();
  const result = await sale(a);
  assert.equal(result.status, "sold");
  assert.deepEqual(await finish(a), result);
  assert.equal(await copies(a), 1);
  assert.equal(
    await value("select card_id from public.user_cards where user_id=$1", a),
    result.card.id
  );
  assert.equal(result.buyerId, a);
  assert.equal(result.bids, 8);
  assert.equal(result.balance, 9870);
  assert.equal((await sale(b)).balance, 10000);
  assert.equal(
    Date.parse(result.history[0].createdAt),
    Date.parse(paris("21:01:10"))
  );

  await t.test(
    "a viewer can settle just the visible, due V2 before the cron",
    async () => {
      const day = "2099-07-09";
      const round = await open(day);
      const legacy = await open("2099-07-07", false);
      const status = key =>
        value("select status from public.auctions where id=$1", key);
      await at("20:54:59", day);
      await bid(b, 60, round);
      await at("21:00:00", day);
      assert.equal(
        await value(
          "select has_function_privilege('anon','public.finish_mystery_v2(uuid)','EXECUTE')"
        ),
        false
      );
      await assert.rejects(finish("", round), /AUTH_REQUIRED/);
      await assert.rejects(finish(late, legacy), /AUCTION_NOT_FOUND/);
      await assert.rejects(
        finish(late, await value("select gen_random_uuid()")),
        /AUCTION_NOT_FOUND/
      );
      await db.exec("update public.event_runtime_config set enabled=false");
      await assert.rejects(finish(late, round), /AUCTION_NOT_FOUND/);
      await db.exec("update public.event_runtime_config set enabled=true");
      assert.equal(await status(round), "active");
      const first = await finish(late, round);
      assert.equal(first.status, "sold");
      assert.deepEqual(first, await call(late, "get_auction($1)", round));
      assert.equal(await status(legacy), "active");
      assert.equal((await finish(a, round)).card.id, first.card.id);
      await settle();
      assert.equal(await status(legacy), "expired");
      const winner = await finish(b, round);
      assert.equal(winner.card.id, first.card.id);
      assert.equal(winner.balance, 9940);
      assert.equal(await copies(b), 1);
      assert.equal(await copies(late), 0);
    }
  );

  await t.test(
    "75 finalists see one double draw and one 48-hour deadline after extra time",
    async () => {
      const day = "2099-07-10";
      const round = await open(day);
      await rows(
        `with people as (
        insert into auth.users(id,raw_user_meta_data)
        select gen_random_uuid(),jsonb_build_object('pseudo','Guest'||i)
        from generate_series(1,73) i returning id
      )
      insert into public.bids(auction_id,bidder_id,amount,created_at)
        select $1,id,50+10*row_number() over(),$2 from people`,
        round,
        paris("18:00:00", day)
      );
      await at("20:54:50", day);
      await bid(late, 790, round);
      await at("20:54:59", day);
      await bid(a, 800, round);
      await at("20:59:50", day);
      await bid(late, 810, round);
      await at("21:00:49.999", day);
      const early = await finish(b, round);
      assert.equal(early.status, "active");
      assert.equal(early.card, null);
      assert.equal(early.mysteryV2.options, null);
      assert.equal(early.mysteryV2.deadline, null);
      const choose = player => call(player, "choose_mystery_card($1,1)", round);
      await assert.rejects(choose(late), /MYSTERY_CHOICE_UNAVAILABLE/);
      await at("21:00:50", day);
      const draw = await finish(b, round);
      assert.equal(draw.status, "sold");
      assert.equal(draw.card, null);
      const { options, participants, deadline } = draw.mysteryV2;
      assert.equal(participants, 75);
      assert.equal(options.length, 2);
      assert.notEqual(options[0].id, options[1].id);
      assert.equal(
        Date.parse(deadline),
        Date.parse(draw.endsAt) + 48 * 3600000
      );
      await at("21:01:00", day);
      await settle();
      assert.deepEqual((await finish(late, round)).mysteryV2, draw.mysteryV2);
      assert.equal(await copies(late), 0);
      await assert.rejects(choose(a), /MYSTERY_CHOICE_UNAVAILABLE/);
      await choose(late);
      assert.equal((await finish(a, round)).card.id, options[1].id);
      assert.equal(await copies(late), 1);
    }
  );
});

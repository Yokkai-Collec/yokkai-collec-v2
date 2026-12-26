import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("prepaid market requests: settlement, exact editions, refunds, permissions and notifications", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const [buyer, seller, other, poor] = Array.from({ length: 4 }, () =>
    randomUUID()
  );
  for (const [index, id] of [buyer, seller, other, poor].entries())
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo: `RequestPlayer${index}` })]
    );
  await db.query(
    "update public.user_profiles set karas_balance=50000 where user_id=any($1::uuid[])",
    [[buyer, other]]
  );
  const card = async (name, rarity = "SSR") =>
    (
      await db.query(
        "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) values('test',$1,$1,'ANIME/MANGA',$2,'https://example.test/card.png') returning id",
        [name, rarity]
      )
    ).rows[0].id;
  const christmas = await card("Hisoka (Christmas)"),
    classic = await card("Hisoka"),
    another = await card("Request Another");
  const copy = async (owner, id = christmas, locked = false, shiny = false) =>
    (
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity,is_locked,is_shiny) values($1,$2,'SSR',$3,$4) returning id",
        [owner, id, locked, shiny]
      )
    ).rows[0].id;
  const call = async (user, sql, params = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      user ?? ""
    ]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(`select public.${sql} value`, params)).rows[0]
        .value;
    } finally {
      await db.exec("reset role");
    }
  };
  const drain = () => db.exec("select public.process_market_request_alerts()");
  const rpc = async (user, sql, params = []) => {
    const value = await call(user, sql, params);
    if (/^(create_market_request|manage_market_requests)/.test(sql))
      await drain();
    return value;
  };
  await t.test(
    "LR #1 follows its current holder and private owners stay anonymous",
    async () => {
      const lr = await card("Discovery LR", "LR");
      const add = async (id, shiny = false) =>
        (
          await db.query(
            "insert into public.user_cards(user_id,card_id,rarity,is_shiny) values($1,$2,'LR',$3) returning id",
            [id, lr, shiny]
          )
        ).rows[0].id;
      const first = await add(seller);
      await add(other);
      await add(other, true);
      const page = (offset = 0, shiny = false) =>
        rpc(buyer, "get_card_discovery($1,$2,1,$3)", [lr, offset, shiny]);
      assert.equal((await page()).owners[0].id, seller);
      await db.query(
        "update public.user_profiles set is_public=false where user_id=$1",
        [seller]
      );
      const hidden = await page();
      assert.equal(hidden.ownerCount, 2);
      assert.deepEqual(hidden.owners, [{ private: true, firstLrCopy: true }]);
      assert.equal((await page(1)).owners[0].firstLrCopy, false);
      assert.equal((await page(0, true)).owners[0].firstLrCopy, true);
      await db.query("update public.user_cards set user_id=$1 where id=$2", [
        other,
        first
      ]);
      const transferred = await page();
      assert.equal(transferred.owners[0].id, other);
      assert.equal(transferred.owners[0].firstLrCopy, true);
      await db.query(
        "update public.user_profiles set is_public=true where user_id=$1",
        [seller]
      );
      await db.query("delete from public.user_cards where card_id=$1", [lr]);
      await db.query("delete from public.cards where id=$1", [lr]);
    }
  );
  const create = (
    user,
    id = christmas,
    price = 8000,
    key = randomUUID(),
    shiny = false
  ) => rpc(user, "create_market_request($1,$2,$3,$4)", [id, price, key, shiny]);
  const fill = (user, id, instance) =>
    rpc(user, "fill_market_request($1,$2)", [id, instance]);
  const cancel = (user, id) => rpc(user, "cancel_market_request($1)", [id]);
  const balance = async id =>
    (
      await db.query(
        "select karas_balance value from public.user_profiles where user_id=$1",
        [id]
      )
    ).rows[0].value;
  const audit = async () =>
    (
      await db.query(
        `select jsonb_build_object(
 'balances',(select jsonb_agg(jsonb_build_array(user_id,karas_balance) order by user_id) from public.user_profiles where user_id=any($1::uuid[])),
 'requests',(select coalesce(jsonb_agg(jsonb_build_array(id,status,price) order by id),'[]') from public.market_requests),
 'sales',(select coalesce(jsonb_agg(jsonb_build_array(id,seller_id,buyer_id,current_price) order by id),'[]') from public.auctions where buy_request_id is not null),
 'transfers',(select coalesce(jsonb_agg(jsonb_build_array(card_instance_id,from_user_id,to_user_id,auction_id,sale_karas) order by id),'[]') from public.regular_pack_card_transfers),
 'notifications',(select coalesce(jsonb_agg(jsonb_build_array(user_id,type,reference_id) order by id),'[]') from public.notifications),
 'alertItems',(select coalesce(jsonb_agg(jsonb_build_array(notice_id,request_id) order by notice_id,request_id),'[]') from public.market_request_alert_items),
 'notificationLimits',(select coalesce(jsonb_agg(jsonb_build_array(user_id,card_id,notified_at) order by user_id,card_id),'[]') from public.market_request_notification_limits)
 ) value`,
        [[buyer, seller, other, poor]]
      )
    ).rows[0].value;
  const unchanged = async (action, pattern) => {
    const before = await audit();
    await assert.rejects(action, pattern);
    assert.deepEqual(
      await audit(),
      before,
      "rejected operation leaves balances and history unchanged"
    );
  };
  await t.test(
    "seller fee rounds down per card with a one Kara minimum",
    async () => {
      assert.deepEqual(
        (
          await db.query(
            "select public.market_request_fee(p) fee from unnest(array[10,19,20,39,40,99,2147483647]) p"
          )
        ).rows.map(r => r.fee),
        [1, 1, 1, 1, 2, 4, 107374182]
      );
    }
  );
  const conservation = async () => {
    const {
      rows: [row]
    } = await db.query(
      "select (select sum(karas_balance) from public.user_profiles where user_id=any($1::uuid[]))+(select coalesce(sum(price),0) from public.market_requests where status='open')+(select coalesce(sum(request_seller_fee),0) from public.auctions) total",
      [[buyer, seller, other, poor]]
    );
    assert.equal(
      Number(row.total),
      100000,
      "available plus escrow plus fees is conserved"
    );
  };
  const sellerAlerts = async user =>
    (await rpc(user, "list_notifications()")).filter(
      n => n.type === "market_request_open"
    );
  const ageSellerAlerts = () =>
    db.query(
      "update public.notifications set created_at=clock_timestamp()-interval '2 hours' where type='market_request_open'"
    );
  const offers = async (user, notice) =>
    (await rpc(user, "browse_market_requests(p_notice=>$1)", [notice])).items;
  const sellerCopy = await copy(seller),
    otherCopy = await copy(other),
    wrong = await copy(seller, classic);
  await db.query(
    "insert into public.wishlists(user_id,card_id) values($1,$2)",
    [poor, christmas]
  );
  await t.test(
    "seller alerts reuse an older unique reference and survive a replay after 24 hours",
    async () => {
      await db.exec("begin");
      try {
        const id = await call(buyer, "create_market_request($1,$2,$3,$4)", [
          christmas,
          100,
          randomUUID(),
          false
        ]);
        const old = (
          await db.query(
            "insert into public.notifications(user_id,type,reference_id,created_at,read_at) values($1,'market_request_open',$2,now()-interval '25 hours',now()) returning id",
            [seller, id]
          )
        ).rows[0].id;
        await drain();
        await db.exec(
          "update public.market_request_notification_limits set notified_at=now()-interval '25 hours'"
        );
        await db.query(
          "insert into public.market_request_alert_queue(buyer_id,request_ids) values($1,array[$2::uuid])",
          [buyer, id]
        );
        await drain();
        assert.equal((await sellerAlerts(seller))[0].id, old);
        assert.equal(
          (
            await db.query(
              "select count(*)::int n from public.notifications where type='market_request_open'"
            )
          ).rows[0].n,
          2
        );
        assert.equal(
          (
            await db.query(
              "select count(*)::int n from public.market_request_alert_items where request_id=$1",
              [id]
            )
          ).rows[0].n,
          2
        );
        assert.equal(
          (await db.query("select * from public.market_request_alert_queue"))
            .rows.length,
          0
        );
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "a bad offer only retries failed sellers, splits, stops at six and can be replayed",
    async () => {
      await db.exec("begin");
      try {
        await call(buyer, "create_market_requests($1::jsonb)", [
          JSON.stringify(
            [christmas, classic].map(card_id => ({
              card_id,
              price: 100,
              client_key: randomUUID()
            }))
          )
        ]);
        await db.exec(`
        create function public.reject_one_offer() returns trigger language plpgsql as $test$
        begin
          if exists(select 1 from public.notifications n join public.market_requests r on r.id=new.request_id
            where n.id=new.notice_id and n.user_id='${seller}' and r.card_id='${classic}') then
            raise exception 'BAD_OFFER';
          end if;
          return new;
        end $test$;
        create trigger reject_one_offer before insert on public.market_request_alert_items for each row execute function public.reject_one_offer();
      `);
        const queue = async () =>
          (
            await db.query(
              "select attempts, retry_sellers, failed_at is not null as stopped from public.market_request_alert_queue"
            )
          ).rows;
        const tick = async () => {
          await db.exec(
            "update public.market_request_alert_queue set ready_at=now()"
          );
          await drain();
        };
        await drain();
        assert.equal((await sellerAlerts(other)).length, 1);
        assert.deepEqual(await queue(), [
          { attempts: 1, retry_sellers: [seller], stopped: false }
        ]);
        await tick();
        assert.equal((await queue()).length, 2);
        await tick();
        assert.equal((await sellerAlerts(seller))[0].requestCount, 1);
        for (let n = 0; n < 4; n++) await tick();
        assert.deepEqual(await queue(), [
          { attempts: 6, retry_sellers: [seller], stopped: true }
        ]);
        await db.exec(
          "drop trigger reject_one_offer on public.market_request_alert_items;update public.market_request_alert_queue set attempts=0,failed_at=null"
        );
        await tick();
        assert.deepEqual(await queue(), []);
        assert.equal((await sellerAlerts(seller))[0].requestCount, 2);
        assert.equal((await sellerAlerts(other)).length, 1);
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "queued alerts exclude seller favorites and cancelled requests without hiding other matches",
    async () => {
      await db.exec("begin");
      try {
        await db.query(
          "insert into public.card_franchises(card_id,franchise,position) values($1,'Favorite test',1)",
          [christmas]
        );
        await db.query(
          "insert into public.binder_favorite_preferences(user_id,binder_key,favorite) select $1,binder_key,true from public.catalogue_binder_links where card_id=$2 limit 1",
          [seller, christmas]
        );
        await copy(seller, another);
        const publish = id =>
          call(buyer, "create_market_request($1,$2,$3,$4)", [
            id,
            100,
            randomUUID(),
            false
          ]);
        await call(buyer, "create_market_requests($1::jsonb)", [
          JSON.stringify(
            [christmas, classic].map(card_id => ({
              card_id,
              price: 100,
              client_key: randomUUID()
            }))
          )
        ]);
        const [fav, allowed] = (
          await db.query(
            "select id from public.market_requests where buyer_id=$1 order by card_id=$2 desc",
            [buyer, christmas]
          )
        ).rows.map(r => r.id);
        await cancel(buyer, await publish(another));
        assert.equal((await sellerAlerts(seller)).length, 0);
        await db.exec(
          "create function public.reject_test_alert() returns trigger language plpgsql as $test$begin raise exception 'TEST_ALERT_FAILURE';end$test$;create trigger reject_test_alert before insert on public.notifications for each row execute function public.reject_test_alert()"
        );
        await drain();
        assert.equal(
          (
            await db.query(
              "select count(*)::int n from public.market_request_alert_queue where attempts=1 and ready_at>now()"
            )
          ).rows[0].n,
          1
        );
        assert.equal((await sellerAlerts(seller)).length, 0);
        await db.exec(
          "drop trigger reject_test_alert on public.notifications;update public.market_request_alert_queue set ready_at=now()"
        );
        await drain();
        await drain();
        const matches = async user =>
          (
            await db.query(
              "select request_id from public.market_request_alert_items i join public.notifications n on n.id=i.notice_id where n.user_id=$1",
              [user]
            )
          ).rows.map(r => r.request_id);
        assert.deepEqual(await matches(seller), [allowed]);
        assert.deepEqual(await matches(other), [fav]);
        assert.equal(
          (await db.query("select * from public.market_request_alert_queue"))
            .rows.length,
          0
        );
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "one private five-second refund job, correct totals, wallet ceiling and atomic rollback",
    async () => {
      assert.deepEqual(
        (
          await db.query(
            "select schedule,active,command from cron.job where jobname='expire-market-requests'"
          )
        ).rows,
        [
          {
            schedule: "5 seconds",
            active: true,
            command: "select public.expire_market_requests()"
          }
        ]
      );
      const expire = async () =>
        (await db.query("select public.expire_market_requests() n")).rows[0].n;
      await db.exec("begin");
      try {
        const first = await create(buyer, christmas, 100);
        const next = await create(buyer, classic, 200);
        const parallel = await create(other, christmas, 300);
        const future = await create(other, classic, 400);
        await db.query(
          "update public.market_requests set expires_at=now()-interval '2 seconds' where id=$1",
          [first]
        );
        await db.query(
          "update public.market_requests set expires_at=now()-interval '1 second' where id in ($1,$2)",
          [next, parallel]
        );
        const before = await audit();
        await db.exec(
          "savepoint failure;create function public.reject_test_credit() returns trigger language plpgsql as $$begin raise exception 'CREDIT_FAILED';end$$;create trigger reject_test_credit before update of karas_balance on public.user_profiles for each row execute function public.reject_test_credit()"
        );
        await assert.rejects(expire, /CREDIT_FAILED/);
        await db.exec("rollback to failure;release failure");
        assert.deepEqual(await audit(), before);
        await db.query(
          "update public.user_profiles set karas_balance=2147483647-200 where user_id=$1",
          [buyer]
        );
        assert.equal(await expire(), 2);
        assert.equal(await balance(buyer), 2147483647 - 100);
        assert.equal(await balance(other), 49600);
        assert.equal(await expire(), 0);
        assert.deepEqual(
          (
            await db.query(
              "select id from public.market_requests where status='open'"
            )
          ).rows
            .map(r => r.id)
            .sort(),
          [next, future].sort()
        );
        await db.query(
          "update public.user_profiles set karas_balance=karas_balance-100 where user_id=$1",
          [buyer]
        );
        assert.equal(await expire(), 1);
        assert.equal(await balance(buyer), 2147483647);
        assert.equal(await expire(), 0);
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "72-hour lifetime, 250 active requests across binders, atomic overflow and renewals",
    async () => {
      const active = user => rpc(user, "get_active_market_request_count()");
      // Isolate notifications, cooldowns and fixtures from the other scenarios.
      await db.exec("begin");
      const rejected = async (sql, params) => {
        const before = await audit();
        await db.exec("savepoint quota");
        await db.query("select set_config('request.jwt.claim.sub',$1,true)", [
          buyer
        ]);
        await db.exec("set local role authenticated");
        await assert.rejects(
          db.query("select public." + sql, params),
          /REQUEST_ACTIVE_LIMIT/
        );
        await db.exec("rollback to quota;release quota");
        assert.deepEqual(await audit(), before);
      };
      try {
        const before = await balance(buyer);
        await db.query(
          `with seeded as (
        insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url,franchise)
        select 'test','quota-'||i,'Quota '||i,'ANIME/MANGA','SSR','https://example.test/card.png','Binder '||(i%4)
        from generate_series(1,249) i returning id
      ) insert into public.market_requests(buyer_id,card_id,rarity,price,client_key,expires_at)
        select $1,id,'SSR',10,gen_random_uuid(),now()+interval '7 days' from seeded`,
          [buyer]
        );
        await copy(seller, another);
        assert.equal(await active(buyer), 249);
        await db.exec("savepoint hints");
        const seeded = await db.query(
          `insert into public.user_cards(user_id,card_id,rarity)
          select $1,id,rarete_base from public.cards where source_id like 'quota-%' limit 25 returning id,card_id`,
          [seller]
        );
        const visible = async () =>
          (await rpc(poor, "browse_market_requests()")).items;
        const live = await visible();
        assert.equal(live.length, 25);
        await db.exec("select public.refresh_market_counts()");
        assert.deepEqual(await visible(), live);
        const light = await rpc(
          seller,
          `browse_market_requests('{"skipOpportunities":true}'::jsonb)`
        );
        assert.equal(light.opportunities, null);
        await db.query(
          "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR')",
          [seller, seeded.rows[0].card_id]
        );
        await db.query(
          "update public.user_cards set is_locked=true where id=$1",
          [seeded.rows[0].id]
        );
        assert.equal((await visible()).length, 25);
        await db.query(
          "update public.user_cards set is_locked=true where card_id=$1",
          [seeded.rows[0].card_id]
        );
        assert.equal((await visible()).length, 24);
        await db.exec("rollback to hints; release hints");
        assert.equal(await active(other), 0);
        const key = randomUUID();
        await rejected("create_market_requests($1::jsonb)", [
          JSON.stringify(
            [christmas, classic].map(card_id => ({
              card_id,
              price: 10,
              client_key: randomUUID()
            }))
          )
        ]);
        const id = await create(buyer, christmas, 10, key);
        const duration = async id =>
          Number(
            (
              await db.query(
                "select extract(epoch from expires_at-created_at) s from public.market_requests where id=$1",
                [id]
              )
            ).rows[0].s
          );
        assert.ok(Math.abs((await duration(id)) - 72 * 3600) < 1);
        assert.equal(await active(buyer), 250);
        assert.equal(await create(buyer, christmas, 10, key), id);
        await rejected("create_market_request($1,$2,$3,$4)", [
          another,
          10,
          randomUUID(),
          false
        ]);
        const independent = await create(other, another, 10);
        await cancel(other, independent);
        await db.query(
          "update public.market_requests set expires_at=now()-interval '1 second' where id=$1",
          [id]
        );
        assert.equal(await active(buyer), 249);
        const last = await create(buyer, classic, 10);
        const renewArgs = [
          "manage_market_requests('renew',$1::jsonb)",
          [JSON.stringify([{ id, price: 10, key: randomUUID() }])]
        ];
        await rejected(...renewArgs);
        await cancel(buyer, last);
        assert.equal(await rpc(buyer, ...renewArgs), 1);
        assert.equal(await active(buyer), 250);
        const renewed = (
          await db.query(
            "select id from public.market_requests where buyer_id=$1 and card_id=$2 and status='open'",
            [buyer, christmas]
          )
        ).rows[0].id;
        assert.ok(Math.abs((await duration(renewed)) - 72 * 3600) < 1);
        await cancel(buyer, renewed);
        assert.equal(await balance(buyer), before);
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "shared supply keeps buyer-specific alternatives, locks and viewer blocks",
    async () => {
      await db.exec("begin");
      try {
        const first = await create(buyer, christmas, 100);
        const second = await create(other, christmas, 120);
        const visible = async () =>
          (await rpc(poor, "browse_market_requests()")).items
            .map(r => r.id)
            .sort();
        const counted = async () =>
          (await rpc(poor, "get_market_counts()")).requests;
        assert.deepEqual(await visible(), [first, second].sort());
        assert.equal(await counted(), 2);
        // The buyer can still use the other seller. The other player cannot sell to themselves.
        await db.query(
          "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2),($2,$3)",
          [buyer, seller, other]
        );
        assert.deepEqual(await visible(), [first]);
        assert.equal(await counted(), 1);
        // The cron worker has no player session. The last candidate is
        // visible to poor but cannot be seen by a player blocking other.
        await db.exec(
          "select set_config('request.jwt.claim.sub','',false); select public.refresh_market_counts()"
        );
        assert.equal(await counted(), 1);
        await db.query(
          "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2)",
          [poor, other]
        );
        assert.equal(await counted(), 0);
        await db.query("delete from public.user_blocks where blocker_id=$1", [
          poor
        ]);
        await db.exec("delete from public.market_count_snapshot");
        await db.query(
          "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2)",
          [poor, buyer]
        );
        assert.deepEqual(await visible(), []);
        await db.query("delete from public.user_blocks where blocker_id=$1", [
          poor
        ]);
        await db.query(
          "update public.user_cards set is_locked=true where id=$1",
          [otherCopy]
        );
        assert.deepEqual(await visible(), []);
        assert.equal(await counted(), 0);
        assert.equal(await rpc(buyer, "get_active_market_request_count()"), 1);
      } finally {
        await db.exec("rollback");
      }
    }
  );
  await t.test(
    "create reserves full price; retry and unique exact-card constraint",
    async () => {
      const key = randomUUID(),
        id = await create(buyer, christmas, 8000, key);
      assert.equal(await balance(buyer), 42000);
      for (const owner of [seller, other]) {
        assert.equal(
          (await rpc(owner, "browse_market_requests()")).notificationsEnabled,
          true
        );
        const alerts = await sellerAlerts(owner);
        assert.equal(alerts.length, 1);
        assert.equal(alerts[0].referenceId, id);
        assert.equal(alerts[0].requestCount, 1);
        assert.equal(alerts[0].karaAmount, 8000);
        const compact = await rpc(owner, "get_notification_badge()");
        assert.ok(compact.unread > 0);
        assert.ok(!compact.items.some(n => n.type === "market_request_open"));
      }
      assert.equal((await sellerAlerts(buyer)).length, 0);
      assert.equal((await sellerAlerts(poor)).length, 0);
      await conservation();
      const before = await audit();
      assert.equal(await create(buyer, christmas, 8000, key), id);
      assert.deepEqual(await audit(), before);
      await unchanged(() => create(buyer), /REQUEST_ALREADY_OPEN/);
      await unchanged(
        () => create(buyer, christmas, 9000, key),
        /REQUEST_RETRY_MISMATCH/
      );
      const { status, saleId } = await fill(seller, id, sellerCopy);
      assert.equal(status, "filled");
      assert.equal(await balance(seller), 7600);
      assert.equal(
        (await rpc(seller, "list_notifications()")).find(
          n => n.type === "auction_sold"
        ).karaAmount,
        7600
      );
      assert.equal(await balance(buyer), 42000);
      await conservation();
      const owned = (
        await db.query(
          "select user_id,is_first_owner,folder_id from public.user_cards where id=$1",
          [sellerCopy]
        )
      ).rows[0];
      assert.deepEqual(owned, {
        user_id: buyer,
        is_first_owner: false,
        folder_id: null
      });
      const transfer = (
        await db.query(
          "select transfer_type,auction_id,sale_karas from public.regular_pack_card_transfers where card_instance_id=$1",
          [sellerCopy]
        )
      ).rows;
      assert.deepEqual(transfer, [
        { transfer_type: "auction_sale", auction_id: saleId, sale_karas: 8000 }
      ]);
      const receipt = await rpc(buyer, "get_auction($1)", [saleId]);
      assert.equal(receipt.status, "sold");
      assert.equal(receipt.amount, 8000);
      const saleReceipt = user =>
        rpc(user, "get_market_request_receipt($1)", [saleId]);
      const buyerReceipt = await saleReceipt(buyer);
      assert.equal(buyerReceipt.name, "HISOKA (CHRISTMAS)");
      assert.equal(buyerReceipt.amount, 8000);
      assert.equal(buyerReceipt.card.image, "https://example.test/card.png");
      const purchase = (await rpc(buyer, "list_notifications()")).find(
        n => n.referenceId === saleId && n.type === "auction_won"
      );
      assert.equal(purchase.purchaseCount, 1);
      assert.equal(purchase.requestCards[0].image, buyerReceipt.card.image);
      assert.equal(purchase.karaAmount, 8000);
      assert.deepEqual(await saleReceipt(seller), buyerReceipt);
      assert.equal(await saleReceipt(other), null);
      assert.equal(
        await rpc(buyer, "get_market_request_receipt($1)", [randomUUID()]),
        null
      );
      assert.equal(
        Number(
          (
            await db.query(
              "select value from public.user_progress_counters where user_id=$1 and metric='auctions_sold'",
              [seller]
            )
          ).rows[0].value
        ),
        1
      );
      const after = await audit();
      assert.deepEqual(await fill(seller, id, sellerCopy), {
        status: "filled",
        saleId
      });
      assert.equal(await cancel(buyer, id), "filled");
      assert.deepEqual(await audit(), after);
      await unchanged(() => fill(other, id, otherCopy), /REQUEST_CLOSED/);
      for (const [user, family, rewards] of [
        [buyer, "request-buyer", [40, 150, 750]],
        [seller, "request-seller", [50, 75, 300]]
      ]) {
        const catalogue = await rpc(user, "get_achievement_catalogue()");
        const tiers = catalogue
          .filter(entry => entry.family === family)
          .sort((a, b) => a.conditionValue - b.conditionValue);
        assert.deepEqual(
          tiers.map(entry => entry.conditionValue),
          [1, 10, 50]
        );
        assert.deepEqual(
          tiers.map(entry => entry.karasReward),
          rewards
        );
        assert.deepEqual(
          tiers
            .filter(entry => entry.completedAt)
            .map(entry => entry.conditionValue),
          [1]
        );
      }
      const progress = await db.query(
        "select user_id, metric, value::int from public.user_progress_counters where metric in ('market_requests_bought', 'market_requests_sold')"
      );
      assert.deepEqual(
        progress.rows.sort((a, b) => a.metric.localeCompare(b.metric)),
        [
          { user_id: buyer, metric: "market_requests_bought", value: 1 },
          { user_id: seller, metric: "market_requests_sold", value: 1 }
        ]
      );
      for (const [user, type] of [
        [buyer, "auction_won"],
        [seller, "auction_sold"]
      ]) {
        const items = await rpc(user, "list_notifications()");
        assert.equal(
          items.filter(n => n.type === type && n.referenceId === saleId).length,
          1
        );
      }
      assert.equal(
        (await rpc(poor, "list_notifications()")).filter(
          n => n.referenceId === saleId
        ).length,
        0,
        "an immediate sale never announces an active wishlist auction"
      );
    }
  );
  await t.test(
    "invalid price, insufficient balance, identity and unavailable copies",
    async () => {
      for (const value of [null, 0, -1, 9])
        await unchanged(() => create(buyer, another, value), /INVALID_REQUEST/);
      await unchanged(() => create(poor), /INSUFFICIENT_KARAS/);
      await unchanged(() => create(null), /AUTH_REQUIRED/);
      const id = await create(buyer);
      await conservation();
      await unchanged(() => fill(seller, id, wrong), /REQUEST_WRONG_CARD/);
      await unchanged(() => fill(buyer, id, sellerCopy), /REQUEST_SELF_SALE/);
      await unchanged(() => fill(seller, id, otherCopy), /CARD_NOT_OWNED/);
      const locked = await copy(seller, christmas, true),
        shiny = await copy(seller, christmas, false, true);
      await unchanged(
        () => fill(seller, id, locked),
        /REQUEST_COPY_UNAVAILABLE/
      );
      await unchanged(() => fill(seller, id, shiny), /REQUEST_WRONG_CARD/);
      const listed = await copy(seller);
      await rpc(seller, "create_auction($1)", [listed]);
      await unchanged(
        () => fill(seller, id, listed),
        /REQUEST_COPY_UNAVAILABLE/
      );
      const engaged = await copy(seller);
      await db.query(
        "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
        [seller, other]
      );
      await db.query(
        "insert into public.trade_offers(from_user,to_user,offered_card_ids,requested_card_ids) values($1,$2,$3,'{}')",
        [seller, other, [engaged]]
      );
      await unchanged(
        () => fill(seller, id, engaged),
        /REQUEST_COPY_UNAVAILABLE/
      );
      await unchanged(() => cancel(other, id), /REQUEST_NOT_OWNER/);
      const before = await balance(buyer);
      assert.equal(await cancel(buyer, id), "cancelled");
      assert.equal(await balance(buyer), before + 8000);
      await conservation();
      const after = await audit();
      assert.equal(await cancel(buyer, id), "cancelled");
      assert.deepEqual(await audit(), after);
    }
  );
  await t.test(
    "expired fill refunds without cron; repeated expiration and cancellation never double-refund",
    async () => {
      const id = await create(buyer);
      await db.query(
        "update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [id]
      );
      const before = await balance(buyer);
      assert.deepEqual(await fill(other, id, otherCopy), { status: "expired" });
      assert.equal(await balance(buyer), before + 8000);
      await conservation();
      const state = await audit();
      await db.exec(
        "select public.expire_market_requests();select public.expire_market_requests()"
      );
      assert.equal(await cancel(buyer, id), "expired");
      assert.deepEqual(await audit(), state);
      const expired = await create(buyer);
      await db.query(
        "update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [expired]
      );
      await db.exec("select public.expire_market_requests()");
      assert.equal(await balance(buyer), before + 8000);
      await conservation();
      const refunded = await audit();
      await db.exec("select public.expire_market_requests()");
      assert.deepEqual(await audit(), refunded);
      await db.exec(
        "update public.market_request_config set lifetime=interval '2 hours'"
      );
      await copy(other, another);
      const configured = await create(buyer, another);
      assert.ok(
        (
          await db.query(
            "select expires_at-created_at<=interval '2 hours 1 second' and expires_at-created_at>interval '1 hour 59 minutes' valid from public.market_requests where id=$1",
            [configured]
          )
        ).rows[0].valid
      );
      await cancel(buyer, configured);
      await conservation();
      const stale = await create(buyer);
      await db.query(
        "update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [stale]
      );
      const replacement = await create(buyer);
      assert.equal(
        (
          await db.query(
            "select status from public.market_requests where id=$1",
            [stale]
          )
        ).rows[0].status,
        "expired"
      );
      await conservation();
      await cancel(buyer, replacement);
      await conservation();
    }
  );
  await t.test(
    "explicit opt-out, exact editions, deduplication and 24-hour cooldown",
    async () => {
      await rpc(seller, "set_market_request_notifications(true)");
      await ageSellerAlerts();
      await rpc(other, "set_market_request_notifications(false)");
      assert.equal(
        (await rpc(other, "browse_market_requests()")).notificationsEnabled,
        false
      );
      const available = await copy(seller, another);
      await copy(other, another);
      const id = await create(buyer, another, 1000);
      await conservation();
      const items = await rpc(seller, "list_notifications()");
      const n = items.find(
        n => n.type === "market_request_open" && n.referenceId === id
      );
      assert.equal(n.cardName, "REQUEST ANOTHER");
      assert.equal(n.karaAmount, 1000);
      assert.equal(
        (await rpc(other, "list_notifications()")).filter(
          n => n.type === "market_request_open" && n.referenceId === id
        ).length,
        0
      );
      await cancel(buyer, id);
      const next = await create(buyer, another, 1000);
      assert.equal(
        (await rpc(seller, "list_notifications()")).filter(
          n => n.type === "market_request_open" && n.referenceId === next
        ).length,
        0
      );
      await cancel(buyer, next);
      await conservation();
      const page = await rpc(seller, "browse_market_requests('',true)");
      assert.ok(Array.isArray(page.items));
      assert.equal(
        (
          await db.query(
            "select count(*)::integer n from public.notifications where type='market_request_open' and reference_id=$1",
            [id]
          )
        ).rows[0].n,
        1
      );
      assert.ok(available);
      const lockedCard = await card("Request Locked Only");
      await copy(seller, lockedCard, true);
      await unchanged(
        () => create(buyer, lockedCard, 1000),
        /REQUEST_NO_UNLOCKED_COPY/
      );
      await copy(other, lockedCard);
      const lockedRequest = await create(buyer, lockedCard, 1000);
      assert.equal(
        (await rpc(seller, "list_notifications()")).filter(
          n =>
            n.type === "market_request_open" && n.referenceId === lockedRequest
        ).length,
        0
      );
      await cancel(buyer, lockedRequest);
      await conservation();
    }
  );
  await t.test(
    "seller alerts group across buyers after reading and only open for their eligible recipient",
    async () => {
      await ageSellerAlerts();
      const a = await card("Wanted One"),
        b = await card("Wanted Two");
      await copy(seller, a);
      await copy(seller, a);
      await copy(poor, a, false, true);
      await copy(buyer, a);
      const spare = await copy(seller, b);
      await copy(buyer, b);
      const id = await create(buyer, a, 700);
      const [notice] = await sellerAlerts(seller);
      assert.equal(notice.referenceId, id);
      assert.equal(notice.requestCount, 1);
      assert.ok(!(await sellerAlerts(buyer)).some(n => n.referenceId === id));
      assert.ok(!(await sellerAlerts(poor)).some(n => n.referenceId === id));
      await rpc(seller, "mark_notification_read($1)", [notice.id]);
      await copy(poor, b);
      await db.query(
        "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2)",
        [poor, other]
      );
      const second = await create(other, b, 900);
      assert.ok(
        !(await sellerAlerts(poor)).some(n => n.referenceId === second)
      );
      await db.query(
        "delete from public.user_blocks where blocker_id=$1 and blocked_id=$2",
        [poor, other]
      );
      const [updated] = await sellerAlerts(seller);
      assert.equal(updated.id, notice.id);
      assert.ok(updated.readAt);
      assert.equal(updated.createdAt, notice.createdAt);
      assert.equal(updated.requestCount, 2);
      assert.equal(updated.karaAmount, 900);
      assert.deepEqual(
        updated.requestCards.map(card => card.name),
        ["WANTED TWO", "WANTED ONE"]
      );
      assert.equal(
        updated.requestCards[0].image,
        "https://example.test/card.png"
      );
      assert.equal(updated.requestCards[0].rarity, "SSR");
      await db.exec("set role service_role");
      try {
        const push = (
          await db.query(
            "select public.get_push_notification($1,$2::timestamptz) value",
            [notice.id, notice.createdAt]
          )
        ).rows[0].value;
        assert.equal(push.notification.id, notice.id);
        assert.equal(push.notification.requestCount, 2);
        assert.equal(push.notification.karaAmount, 900);
      } finally {
        await db.exec("reset role");
      }
      assert.deepEqual(
        (await offers(seller, notice.id)).map(r => r.id),
        [second, id]
      );
      assert.deepEqual(await offers(buyer, notice.id), []);
      await db.query(
        "update public.user_cards set is_locked=true where id=$1",
        [spare]
      );
      assert.deepEqual(
        (await offers(seller, notice.id)).map(r => r.id),
        [id]
      );
      const [remaining] = await sellerAlerts(seller);
      assert.equal(remaining.karaAmount, 700);
      assert.deepEqual(
        remaining.requestCards.map(card => card.name),
        ["WANTED ONE"]
      );
      await cancel(buyer, id);
      assert.equal((await sellerAlerts(seller))[0].requestCount, 0);
      assert.deepEqual((await sellerAlerts(seller))[0].requestCards, []);
      await cancel(other, second);
      await conservation();
    }
  );
  await t.test(
    "read order, own history, page boundaries and permissions",
    async () => {
      const a = await create(buyer, christmas, 1000),
        b = await create(other, christmas, 2000);
      await conservation();
      const page = await rpc(seller, "browse_market_requests()"),
        index = id => page.items.findIndex(r => r.id === id);
      assert.ok(index(b) < index(a));
      await cancel(other, b);
      const equal = await create(other, christmas, 1000);
      const tied = await rpc(seller, "browse_market_requests()");
      assert.ok(
        tied.items.findIndex(r => r.id === a) <
          tied.items.findIndex(r => r.id === equal),
        "equal prices use the oldest request first"
      );
      const first = await rpc(
          seller,
          "browse_market_requests('',false,false,null,1,0)"
        ),
        second = await rpc(
          seller,
          "browse_market_requests('',false,false,null,1,1)"
        );
      assert.notEqual(first.items[0].id, second.items[0].id);
      const history = await rpc(buyer, "browse_market_requests('',false,true)");
      assert.ok(history.items.every(r => r.mine && r.buyerId === buyer));
      await db.exec("set role authenticated");
      try {
        await assert.rejects(
          db.exec("update public.market_requests set price=10"),
          /permission denied/
        );
      } finally {
        await db.exec("reset role");
      }
      const roles = (
        await db.query(
          "select has_function_privilege('anon','public.fill_market_request(uuid,uuid)','execute') anon,has_function_privilege('authenticated','public.expire_market_requests()','execute') player"
        )
      ).rows[0];
      assert.deepEqual(roles, { anon: false, player: false });
      await cancel(buyer, a);
      await cancel(other, equal);
      await conservation();
    }
  );
  await t.test(
    "sales preserve equipped cosmetics through the existing transfer helper",
    async () => {
      const lr = await card("Request Effects", "LR");
      const instance = (
        await db.query(
          "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'LR') returning id",
          [seller, lr]
        )
      ).rows[0].id;
      await db.query(
        "insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid) values($1,'violet_dusk',1,1000)",
        [seller]
      );
      await rpc(seller, "set_card_cosmetic($1,'filter','violet_dusk')", [
        instance
      ]);
      const id = await create(buyer, lr, 1000);
      await conservation();
      const sale = await fill(seller, id, instance);
      await conservation();
      assert.deepEqual(
        (await rpc(buyer, "get_auction($1)", [sale.saleId])).card.cosmetics,
        { filter: "violet_dusk" }
      );
      assert.deepEqual(
        (await rpc(buyer, "get_my_card_cosmetics()")).equipped[instance],
        { filter: "violet_dusk" }
      );
      assert.equal(
        (
          await db.query(
            "select count(*)::integer n from public.card_cosmetic_purchases where user_id=$1 and cosmetic_id='violet_dusk'",
            [seller]
          )
        ).rows[0].n,
        0
      );
    }
  );
  await t.test(
    "shared market filters apply categories, multiple rarities and sorting before pagination",
    async () => {
      const comic = await card("Filter Batman", "LR");
      await db.query("update public.cards set categorie='COMICS' where id=$1", [
        comic
      ]);
      const low = await create(buyer, christmas, 1000);
      const high = await create(other, christmas, 2000);
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'LR')",
        [seller, comic]
      );
      const lr = await create(buyer, comic, 1500);
      await conservation();
      const before = await audit();
      const browse = (
        rarity = "",
        category = "",
        sort = "desc",
        limit = 50,
        offset = 0,
        mine = false,
        query = ""
      ) =>
        rpc(
          seller,
          "browse_market_requests($1,false,$2,null,$3,$4,null,null,$5,$6,$7)",
          [query, mine, limit, offset, rarity, category, sort]
        );
      const ids = result => result.items.map(item => item.id);
      assert.deepEqual(ids(await browse("LR", "COMICS", "desc", 1)), [lr]);
      assert.deepEqual(ids(await browse('["SSR","LR"]', "", "asc")), [
        low,
        lr,
        high
      ]);
      assert.deepEqual(ids(await browse('["SSR","LR"]', "", "desc", 1, 1)), [
        lr
      ]);
      assert.deepEqual(ids(await browse("SSR", "ANIME/MANGA", "desc")), [
        high,
        low
      ]);
      assert.deepEqual(ids(await browse("SSR", "COMICS")), []);
      const categories = (
        await browse("SSR", "ANIME/MANGA", "desc", 1, 100, false, "NoMatch")
      ).categories;
      assert.deepEqual(
        categories,
        ["ANIME/MANGA", "COMICS"],
        "categories stay available outside the current filter and page"
      );
      await db.query(
        "update public.market_requests set expires_at=clock_timestamp()+interval '1 hour' where id=$1",
        [low]
      );
      assert.equal((await browse("", "", "end", 1)).items[0].id, low);
      await assert.rejects(browse("", "", "popular"), /INVALID_MARKET_FILTER/);
      const history = await rpc(
        buyer,
        "browse_market_requests('',false,true,null,50,0,null,null,'LR','COMICS','asc')"
      );
      assert.deepEqual(ids(history), [lr]);
      assert.deepEqual(
        await audit(),
        before,
        "filter reads never change balances, sales or provenance"
      );
      for (const [user, id] of [
        [buyer, low],
        [other, high],
        [buyer, lr]
      ])
        await cancel(user, id);
      await conservation();
    }
  );
  await t.test(
    "market counters are global, authenticated and exclude expired requests before cron",
    async () => {
      const initial = await rpc(seller, "get_market_counts()");
      assert.equal(
        initial.auctions,
        (await rpc(seller, "browse_auctions_page(1)")).counts.active
      );
      const id = await create(buyer, christmas, 1000);
      const before = await audit();
      const counts = await rpc(seller, "get_market_counts()");
      assert.equal(counts.requests, initial.requests + 1);
      await db.exec(
        "select set_config('request.jwt.claim.sub','',false); select public.refresh_market_counts()"
      );
      assert.deepEqual(await rpc(seller, "get_market_counts()"), counts);
      await assert.rejects(
        rpc(seller, "refresh_market_counts()"),
        /permission denied/
      );
      await db.query(
        "update public.market_count_snapshot set measured_at=now()-interval '1 minute'"
      );
      await rpc(
        seller,
        "browse_market_requests('NoMatch',false,false,null,1,99)"
      );
      assert.deepEqual(await rpc(seller, "get_market_counts()"), counts);
      assert.deepEqual(
        await audit(),
        before,
        "counting never changes balances or history"
      );
      await db.query(
        "update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id=$1",
        [id]
      );
      assert.equal(
        (await rpc(seller, "get_market_counts()")).requests,
        initial.requests
      );
      await assert.rejects(rpc(null, "get_market_counts()"), /AUTH_REQUIRED/);
      assert.equal(
        (
          await db.query(
            "select has_function_privilege('anon','public.get_market_counts()','execute') allowed"
          )
        ).rows[0].allowed,
        false
      );
      await cancel(buyer, id);
      await conservation();
    }
  );
  await t.test(
    "request authors expose public identities and current entitled cosmetics",
    async () => {
      const id = await create(buyer);
      const readAuthor = async () => {
        const page = await rpc(seller, "browse_market_requests()");
        return page.items.find(r => r.id === id).buyer;
      };
      assert.deepEqual(await readAuthor(), {
        pseudo: "RequestPlayer0",
        avatarUrl: null,
        profileStyle: { active: false, style: {}, titleId: "collector" }
      });
      await db.query(
        "insert into public.pro_access_grants(user_id,reason) values($1,'Request author test')",
        [buyer]
      );
      const style = {
        font: "gothic",
        effect: "neon",
        color: "#ffffff",
        secondary: "#ff52bf",
        badges: ["crystal"],
        avatarFrame: "bloodmoon"
      };
      await db.query(
        "insert into public.profile_customizations(user_id,style) values($1,$2)",
        [buyer, JSON.stringify(style)]
      );
      const avatar = `http://localhost:54321/storage/v1/object/public/avatars/${buyer}/avatar.gif`;
      await db.query(
        "insert into public.profile_media_assets(path,user_id,purpose,mime_type,animated,public_url) values($1,$2,'avatar','image/gif',true,$3)",
        [`${buyer}/avatar.gif`, buyer, avatar]
      );
      await db.query(
        "update public.user_profiles set avatar_url=$1 where user_id=$2",
        [avatar, buyer]
      );
      const before = await audit();
      assert.deepEqual(await readAuthor(), {
        pseudo: "RequestPlayer0",
        avatarUrl: avatar,
        profileStyle: {
          active: true,
          proMonths: 0,
          proStreak: 0,
          style,
          titleId: "collector"
        }
      });
      await db.query(
        "update public.pro_access_grants set expires_at=now()-interval '1 second' where user_id=$1",
        [buyer]
      );
      assert.deepEqual((await readAuthor()).profileStyle, {
        active: false,
        style: {},
        titleId: "collector"
      });
      assert.deepEqual(
        await audit(),
        before,
        "reading author cosmetics never alters financial history"
      );
      await assert.rejects(
        rpc(null, "browse_market_requests()"),
        /AUTH_REQUIRED/
      );
      assert.equal(
        (
          await db.query(
            "select has_function_privilege('anon','public.browse_market_requests(text,boolean,boolean,uuid,integer,integer,boolean,boolean,text,text,text,uuid)','execute') allowed"
          )
        ).rows[0].allowed,
        false
      );
      await cancel(buyer, id);
      await conservation();
    }
  );
  await t.test(
    "bulk creation reserves each price atomically; retries, rollback and ACL",
    async () => {
      await ageSellerAlerts();
      const first = await card("Batch first"),
        second = await card("Batch second");
      const drafts = [
        {
          card_id: first,
          price: 50,
          client_key: randomUUID(),
          buyer_id: other
        },
        { card_id: second, price: 70, client_key: randomUUID() }
      ];
      await copy(seller, first);
      await copy(seller, second);
      await rpc(seller, "set_market_request_notifications(true)");
      const batch = (user, items) =>
        rpc(user, "create_market_requests($1::jsonb)", [JSON.stringify(items)]);
      const initialBalance = await balance(buyer);
      const otherBalance = await balance(other);
      const ids = await batch(buyer, drafts);
      assert.equal(ids.length, 2);
      const matching = (await sellerAlerts(seller)).filter(n =>
        ids.includes(n.referenceId)
      );
      assert.equal(matching.length, 1);
      const [alert] = matching;
      assert.equal(alert.requestCount, 2);
      assert.equal(alert.karaAmount, 70);
      const linked = await offers(seller, alert.id);
      assert.deepEqual(
        linked.map(r => r.price),
        [70, 50]
      );
      assert.deepEqual(linked.map(r => r.id).sort(), [...ids].sort());
      assert.deepEqual(await offers(buyer, alert.id), []);
      assert.deepEqual(await offers(other, alert.id), []);
      assert.equal(await balance(buyer), initialBalance - 120);
      assert.equal(
        await balance(other),
        otherBalance,
        "client-supplied buyer identity is ignored"
      );
      const rows = (
        await db.query(
          "select card_id,price,status,buyer_id from public.market_requests where id=any($1::uuid[]) order by price",
          [ids]
        )
      ).rows;
      assert.deepEqual(rows, [
        { card_id: first, price: 50, status: "open", buyer_id: buyer },
        { card_id: second, price: 70, status: "open", buyer_id: buyer }
      ]);
      await conservation();
      const before = await audit();
      assert.deepEqual(await batch(buyer, [...drafts].reverse()), ids);
      assert.deepEqual(
        await audit(),
        before,
        "batch retry never debits twice or repeats notifications"
      );
      await unchanged(
        () => batch(buyer, [{ ...drafts[0], price: 60 }, drafts[1]]),
        /REQUEST_RETRY_MISMATCH/
      );
      for (const id of ids) await cancel(buyer, id);
      assert.deepEqual(await offers(seller, alert.id), []);
      assert.equal(await balance(buyer), initialBalance);
      await conservation();

      const fresh = () =>
        drafts.map(item => ({ ...item, client_key: randomUUID() }));
      await db.query(
        "delete from public.market_request_notification_limits where card_id=any($1::uuid[])",
        [[first, second]]
      );
      // Choose the failing row last in the server's deterministic order, after one debit.
      const ordered = fresh().sort((a, b) =>
        a.card_id.localeCompare(b.card_id)
      );
      await unchanged(
        () =>
          batch(buyer, [ordered[0], { ...ordered[1], price: initialBalance }]),
        /INSUFFICIENT_KARAS/
      );
      await unchanged(
        () => batch(buyer, [ordered[0], { ...ordered[1], price: 9 }]),
        /INVALID_REQUEST/
      );
      await unchanged(
        () => batch(buyer, [ordered[0], { ...ordered[1], rarity: "LR" }]),
        /REQUEST_CARD_INVALID/
      );
      await unchanged(
        () =>
          batch(buyer, [
            ordered[0],
            { ...ordered[0], client_key: randomUUID() }
          ]),
        /REQUEST_ALREADY_OPEN/
      );
      await unchanged(
        () =>
          batch(buyer, [
            ordered[0],
            { ...ordered[1], client_key: ordered[0].client_key }
          ]),
        /INVALID_REQUEST/
      );
      await unchanged(
        () =>
          batch(buyer, [
            { ...ordered[0], client_key: ordered[0].client_key.toUpperCase() },
            ordered[0]
          ]),
        /INVALID_REQUEST/
      );
      for (const malformed of [
        [],
        null,
        {},
        [{ ...ordered[0], price: 10.5 }],
        [{ ...ordered[0], price: "50" }],
        [{ ...ordered[0], price: 2147483648 }],
        [{ ...ordered[0], card_id: "bad-uuid" }]
      ])
        await unchanged(() => batch(buyer, malformed), /INVALID_REQUEST/);
      await unchanged(
        () => batch(buyer, Array(1001).fill(ordered[0])),
        /REQUEST_BATCH_TOO_LARGE/
      );
      await unchanged(() => batch(null, fresh()), /AUTH_REQUIRED/);
      await unchanged(() => batch(poor, fresh()), /INSUFFICIENT_KARAS/);
      assert.equal(
        (
          await db.query(
            "select has_function_privilege('anon','public.create_market_requests(jsonb)','execute') allowed"
          )
        ).rows[0].allowed,
        false
      );
      assert.equal(
        (
          await db.query(
            "select has_function_privilege('service_role','public.create_market_requests(jsonb)','execute') allowed"
          )
        ).rows[0].allowed,
        false
      );
      assert.equal(await balance(buyer), initialBalance);
      await conservation();
    }
  );
  await t.test(
    "only another player's unlocked exact copy qualifies; last lock refunds each buyer once",
    async () => {
      const exact = await card("Eligible edition");
      const lock = (user, id, value = true) =>
        rpc(user, "set_collection_card_locked($1,$2)", [id, value]);
      await unchanged(() => create(buyer, exact), /REQUEST_NO_UNLOCKED_COPY/);
      const own = await copy(buyer, exact);
      await copy(seller, exact, false, true);
      const a = await copy(seller, exact, true);
      const b = await copy(other, exact, true);
      await unchanged(() => create(buyer, exact), /REQUEST_NO_UNLOCKED_COPY/);
      await unchanged(
        () =>
          rpc(buyer, "create_market_request($1,100,$2,true,true)", [
            exact,
            randomUUID()
          ]),
        /REQUEST_NO_UNLOCKED_COPY/
      );
      await unchanged(
        () =>
          rpc(buyer, "create_market_requests($1::jsonb)", [
            JSON.stringify(
              [christmas, exact].map(card_id => ({
                card_id,
                price: 100,
                client_key: randomUUID()
              }))
            )
          ]),
        /REQUEST_NO_UNLOCKED_COPY/
      );
      await lock(seller, a, false);
      const initial = await balance(buyer),
        key = randomUUID();
      const id = await create(buyer, exact, 1000, key);
      const shiny = await create(buyer, exact, 200, randomUUID(), true);
      const secondBuyer = await create(other, exact, 500);
      const counts = await rpc(buyer, "get_market_counts()");
      await lock(other, b, false);
      await lock(seller, a);
      assert.equal(await balance(buyer), initial - 1200);
      await rpc(other, "lock_collection_cards($1::uuid[])", [[b]]);
      assert.equal(await balance(buyer), initial - 200);
      assert.equal(
        (await rpc(buyer, "get_market_counts()")).requests,
        counts.requests - 1
      );
      const list = () =>
        rpc(buyer, "browse_market_requests('',false,false,$1)", [exact]);
      assert.deepEqual(
        (await list()).items.map(r => r.id).sort(),
        [shiny, secondBuyer].sort()
      );
      const notice = (
        await rpc(buyer, "list_notifications(30,true)")
      ).items.filter(
        n => n.referenceId === id && n.type === "market_request_locked"
      );
      assert.equal(notice.length, 1);
      assert.equal(notice[0].cardName, "ELIGIBLE EDITION");
      assert.equal(notice[0].karaAmount, 1000);
      const badge = await rpc(buyer, "get_notification_badge()");
      assert.equal(
        badge.unread,
        (await rpc(buyer, "list_notifications(30,true)")).items.filter(
          n => !n.readAt
        ).length
      );
      assert.equal(
        badge.items.find(n => n.id === notice[0].id)?.karaAmount,
        1000
      );
      assert.ok(badge.changes.some(n => n.id === notice[0].id));
      assert.equal(notice[0].readAt, null);
      assert.ok(
        !(await rpc(seller, "list_notifications()")).some(
          n => n.referenceId === id && n.type === "market_request_locked"
        )
      );
      const after = await audit();
      await lock(other, b);
      assert.equal(await create(buyer, exact, 1000, key), id);
      assert.equal(await cancel(buyer, id), "cancelled");
      assert.deepEqual(await audit(), after);
      await lock(buyer, own);
      assert.equal(await cancel(other, secondBuyer), "cancelled");
      assert.ok(
        (await rpc(other, "list_notifications()")).some(
          n =>
            n.referenceId === secondBuyer &&
            n.type === "market_request_locked" &&
            n.karaAmount === 500
        )
      );
      await lock(other, b, false);
      assert.deepEqual(
        (await list()).items.map(r => r.id),
        [shiny]
      );
      await cancel(buyer, shiny);
      await cancel(buyer, await create(buyer, exact));
      assert.equal(await balance(buyer), initial);
      await conservation();
    }
  );
  await t.test(
    "loss of the last external copy refunds on transfer or deletion without a false lock alert",
    async () => {
      const exact = await card("Other loss");
      for (const action of [
        "update public.user_cards set user_id=$2 where id=$1",
        "delete from public.user_cards where id=$1"
      ]) {
        // Each case starts a separate alert window.
        await db.query(
          "update public.notifications set created_at=clock_timestamp()-interval '2 hours' where user_id=$1 and type in ('market_request_locked','market_request_unavailable')",
          [buyer]
        );
        const instance = await copy(other, exact);
        const initial = await balance(buyer);
        const id = await create(buyer, exact, 350);
        await db.query(
          action,
          action.startsWith("update") ? [instance, buyer] : [instance]
        );
        assert.equal(await balance(buyer), initial);
        assert.ok(
          (await rpc(buyer, "list_notifications()")).some(
            n =>
              n.referenceId === id &&
              n.type === "market_request_unavailable" &&
              n.karaAmount === 350
          )
        );
        await conservation();
      }
    }
  );
  await t.test(
    "one refund alert per buyer and hour, including bulk locks and later refunds after dismissal",
    async () => {
      const initial = await balance(buyer);
      const alerts = async () =>
        (await rpc(buyer, "list_notifications(30,true)")).items.filter(
          n => n.type === "market_request_locked"
        );
      const startWindow = () =>
        db.query(
          "update public.notifications set created_at=clock_timestamp()-interval '2 hours' where user_id=$1 and type in ('market_request_locked','market_request_unavailable')",
          [buyer]
        );
      await startWindow();
      const before = (await alerts()).length;
      const copies = [];
      for (const price of [100, 200, 300, 400, 500]) {
        const edition = await card("Refund " + price);
        copies.push(await copy(seller, edition));
        await create(buyer, edition, price);
      }
      await rpc(seller, "lock_collection_cards($1::uuid[])", [
        copies.slice(0, 2)
      ]);
      const [notice] = await alerts();
      assert.equal((await alerts()).length, before + 1);
      assert.equal(notice.karaAmount, 300);
      assert.equal(notice.refundCards.length, 2);
      assert.equal(await balance(buyer), initial - 1200);
      await rpc(seller, "set_collection_card_locked($1,true)", [copies[2]]);
      assert.equal((await alerts())[0].karaAmount, 600);
      assert.equal(
        await rpc(buyer, "mark_notification_read($1)", [notice.id]),
        1
      );
      await rpc(seller, "set_collection_card_locked($1,true)", [copies[3]]);
      const grouped = await alerts();
      assert.equal(grouped.length, before + 1);
      assert.equal(grouped[0].id, notice.id);
      assert.equal(grouped[0].createdAt, notice.createdAt, "no new push");
      assert.ok(grouped[0].readAt, "no second pop-up after dismissal");
      assert.equal(grouped[0].karaAmount, 1000);
      assert.deepEqual(
        grouped[0].refundCards.sort((a, b) => a.amount - b.amount),
        [100, 200, 300, 400].map(amount => ({
          name: "REFUND " + amount,
          amount
        }))
      );
      assert.equal(await balance(buyer), initial - 500);
      await startWindow();
      await rpc(seller, "set_collection_card_locked($1,true)", [copies[4]]);
      const next = await alerts();
      assert.equal(next.length, before + 2);
      assert.notEqual(next[0].id, notice.id);
      assert.equal(next[0].readAt, null);
      assert.equal(next[0].karaAmount, 500);
      assert.equal(await balance(buyer), initial);
      await conservation();
    }
  );
  await t.test(
    "binder-sized batch keeps every price and refunds the full reserve",
    async () => {
      const cards = (
        await db.query(
          "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) select 'test','batch-scale-'||n,'Batch scale '||n,'ANIME/MANGA','SSR','https://example.test/card.png' from generate_series(1,75) n returning id"
        )
      ).rows;
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='test' and source_id like 'batch-scale-%'",
        [seller]
      );
      const drafts = cards.map((card, index) => ({
        card_id: card.id,
        price: 20 + index,
        client_key: randomUUID()
      }));
      const total = drafts.reduce((sum, item) => sum + item.price, 0);
      const initial = await balance(buyer);
      const batch = () =>
        rpc(buyer, "create_market_requests($1::jsonb)", [
          JSON.stringify(drafts)
        ]);
      await ageSellerAlerts();
      const ids = await batch();
      assert.equal(ids.length, 75);
      const [alert] = await sellerAlerts(seller);
      assert.equal(alert.requestCount, 75);
      assert.deepEqual(
        alert.requestCards.map(card => card.name),
        ["BATCH SCALE 75", "BATCH SCALE 74", "BATCH SCALE 73", "BATCH SCALE 72"]
      );
      assert.equal(await balance(buyer), initial - total);
      const history = (
        await db.query(
          "select card_id,price,status from public.market_requests where id=any($1::uuid[]) order by card_id",
          [ids]
        )
      ).rows;
      assert.deepEqual(
        history,
        drafts
          .map(({ card_id, price }) => ({ card_id, price, status: "open" }))
          .sort((a, b) => a.card_id.localeCompare(b.card_id))
      );
      await conservation();
      const before = await audit();
      assert.deepEqual(await batch(), ids);
      assert.deepEqual(await audit(), before);
      for (const id of ids) await cancel(buyer, id);
      assert.equal(await balance(buyer), initial);
      assert.equal(
        (
          await db.query(
            "select count(*)::int count from public.market_requests where id=any($1::uuid[]) and status='cancelled'",
            [ids]
          )
        ).rows[0].count,
        75
      );
      await conservation();
    }
  );
  await t.test(
    "catalogue ownership counts use exact editions, own rows and include locked copies",
    async () => {
      const exact = await card("Owned Christmas"),
        classic = await card("Owned classic"),
        unknown = randomUUID();
      await copy(buyer, exact, true);
      await copy(buyer, exact, false, true);
      await copy(seller, exact);
      await copy(buyer, classic);
      const before = await audit();
      const counts = user =>
        rpc(user, "get_market_request_owned_counts($1::uuid[])", [
          [exact, classic, unknown, exact]
        ]);
      assert.deepEqual(await counts(buyer), {
        [exact]: 2,
        [classic]: 1,
        [unknown]: 0
      });
      assert.deepEqual(await counts(seller), {
        [exact]: 1,
        [classic]: 0,
        [unknown]: 0
      });
      assert.deepEqual(
        await rpc(buyer, "get_market_request_owned_counts('{}')"),
        {}
      );
      assert.deepEqual(
        await audit(),
        before,
        "counting owned copies never changes balances or history"
      );
      await unchanged(() => counts(null), /AUTH_REQUIRED/);
      await unchanged(
        () =>
          rpc(buyer, "get_market_request_owned_counts($1::uuid[])", [
            Array(1001).fill(exact)
          ]),
        /INVALID_REQUEST/
      );
      assert.equal(
        (
          await db.query(
            "select has_function_privilege('anon','public.get_market_request_owned_counts(uuid[])','execute') allowed"
          )
        ).rows[0].allowed,
        false
      );
      assert.equal(
        (
          await db.query(
            "select prosecdef from pg_proc where oid='public.get_market_request_owned_counts(uuid[])'::regprocedure"
          )
        ).rows[0].prosecdef,
        false
      );
      await conservation();
    }
  );
  await t.test(
    "missing-card catalogue filters before paging and respects exact ownership",
    async () => {
      const cards = (
        await db.query(
          "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) select 'test','missing-'||n,'Missing Pick '||lpad(n::text,3,'0'),'ANIME/MANGA','SSR','https://example.test/card.png' from generate_series(1,140) n returning id,nom"
        )
      ).rows.sort((a, b) => a.nom.localeCompare(b.nom));
      await db.query(
        "insert into public.card_franchises(card_id,franchise,position) select id,'Request Missing Binder',1 from public.cards where source='test' and source_id like 'missing-%'"
      );
      for (const [index, item] of cards.slice(0, 70).entries())
        await copy(buyer, item.id, index === 0, index === 1);
      await copy(seller, cards[70].id);
      const bonus = await card("Limited edition for binder");
      await db.query("update public.cards set event_only=true where id=$1", [
        bonus
      ]);
      await db.query(
        "insert into public.card_franchises(card_id,franchise,position) values($1,'Request Missing Binder',1)",
        [bonus]
      );
      await copy(seller, bonus);
      // Define the full binder before granting stock. Otherwise the supplier
      // briefly completes 140/140 and earns a separate 4,400 Kara reward.
      const unavailable = await card("No supply");
      await db.query(
        "insert into public.card_franchises(card_id,franchise,position) values($1,'Request Missing Binder',1)",
        [unavailable]
      );
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='test' and source_id like 'missing-%'",
        [other]
      );
      await copy(poor, classic, true);
      const outside = await card("Outside exact membership");
      await db.query(
        "insert into public.card_franchises(card_id,franchise,position) values($1,'Request Missing Binder Extra',1)",
        [outside]
      );
      const before = await audit();
      const binderPage = (
        user,
        binder = "Request Missing Binder",
        stable = false,
        missing = true,
        offset = 0,
        category = "ANIME/MANGA",
        rarity = "SSR"
      ) =>
        rpc(
          user,
          "get_market_request_binder_cards_page($1,$2,$3,$4,$5,$6,$7,$8)",
          [binder, stable, "", category, rarity, missing, offset, 50]
        );
      await copy(seller, unavailable, true);
      await copy(buyer, unavailable);
      const binderFirst = await binderPage(buyer),
        binderSecond = await binderPage(buyer, undefined, false, true, 50);
      assert.equal(binderFirst.total, 70);
      assert.deepEqual(
        [...binderFirst.items, ...binderSecond.items].map(c => c.id),
        cards.slice(70).map(c => c.id),
        "exact membership excludes similar license names before paging"
      );
      assert.equal(
        (await binderPage(buyer, undefined, false, false)).total,
        140
      );
      const stableKey = (
        await db.query(
          "select binder_key from public.catalogue_binder_links where card_id=$1 and display_name='Request Missing Binder' limit 1",
          [cards[70].id]
        )
      ).rows[0]?.binder_key;
      assert.ok(stableKey, "canonical binder identity must be available");
      const requestable = (key, stable, offset) =>
        rpc(
          buyer,
          "get_requestable_binder_cards_page($1,$2,'','ANIME/MANGA','SSR',$3,50,'rarity')",
          [key, stable, offset]
        );
      const firstRequestable = await requestable(
        "Request Missing Binder",
        false,
        0
      );
      assert.equal(firstRequestable.total, 70);
      assert.equal(firstRequestable.binderOwned, 71);
      assert.equal(firstRequestable.binderTotal, 141);
      assert.deepEqual(firstRequestable, await requestable(stableKey, true, 0));
      assert.deepEqual(
        [
          ...firstRequestable.items,
          ...(await requestable(stableKey, true, 50)).items
        ].map(c => c.id),
        cards.slice(70).map(c => c.id)
      );
      assert.deepEqual(await binderPage(buyer, stableKey, true), binderFirst);
      assert.deepEqual(
        await binderPage(buyer, stableKey, true, true, 50),
        binderSecond
      );
      assert.deepEqual(await binderPage(buyer, "Unknown binder"), {
        items: [],
        total: 0
      });
      assert.deepEqual(
        await binderPage(buyer, stableKey, true, true, 0, "COMICS"),
        { items: [], total: 0 }
      );
      assert.deepEqual(
        await binderPage(
          buyer,
          undefined,
          false,
          true,
          0,
          '["COMICS","ANIME/MANGA"]',
          '["SSR","LR"]'
        ),
        binderFirst
      );
      await unchanged(() => binderPage(null), /AUTH_REQUIRED/);
      await unchanged(() => binderPage(buyer, ""), /INVALID_REQUEST/);
      for (const role of ["anon", "service_role"])
        assert.equal(
          (
            await db.query(
              "select has_function_privilege($1,'public.get_market_request_binder_cards_page(text,boolean,text,text,text,boolean,integer,integer)','execute') allowed",
              [role]
            )
          ).rows[0].allowed,
          false
        );
      const editions = await rpc(
        poor,
        "get_missing_market_request_cards_page($1)",
        ["Hisoka"]
      );
      assert.ok(
        editions.items.some(item => item.id === christmas),
        "owning the classic card must not hide its Christmas edition"
      );
      assert.ok(!editions.items.some(item => item.id === classic));
      const missing = (
        user,
        offset = 0,
        category = "ANIME/MANGA",
        rarity = "SSR"
      ) =>
        rpc(user, "get_missing_market_request_cards_page($1,$2,$3,$4,$5)", [
          "request missing binder pick",
          category,
          rarity,
          offset,
          50
        ]);
      const first = await missing(buyer),
        second = await missing(buyer, 50);
      assert.equal(first.total, 70);
      assert.equal(second.total, 70);
      assert.deepEqual(
        [...first.items, ...second.items].map(c => c.id),
        cards.slice(70).map(c => c.id)
      );
      assert.equal(
        (await missing(seller)).total,
        139,
        "other players ownership must not exclude cards"
      );
      assert.deepEqual(await missing(buyer, 0, "COMICS"), {
        items: [],
        total: 0
      });
      assert.deepEqual(
        await missing(buyer, 0, '["COMICS","ANIME/MANGA"]', '["SSR","LR"]'),
        first
      );
      const all = [];
      for (const offset of [0, 60, 120]) {
        const result = await rpc(
          buyer,
          "get_catalogue_cards_page($1,$2,$3,$4,$5)",
          ["request missing binder pick", "ANIME/MANGA", "SSR", offset, 60]
        );
        all.push(...result.items);
      }
      const owned = new Set(cards.slice(0, 70).map(c => c.id));
      assert.deepEqual(
        [...first.items, ...second.items],
        all.filter(c => !owned.has(c.id))
      );
      assert.deepEqual(
        await audit(),
        before,
        "catalogue filtering never changes balances or history"
      );
      await unchanged(() => missing(null), /AUTH_REQUIRED/);
      for (const role of ["anon", "service_role"])
        assert.equal(
          (
            await db.query(
              "select has_function_privilege($1,'public.get_missing_market_request_cards_page(text,text,text,integer,integer)','execute') allowed",
              [role]
            )
          ).rows[0].allowed,
          false
        );
      assert.equal(
        (
          await db.query(
            "select prosecdef from pg_proc where oid='public.get_missing_market_request_cards_page(text,text,text,integer,integer)'::regprocedure"
          )
        ).rows[0].prosecdef,
        false
      );
      await conservation();
    }
  );
  await t.test(
    "card sheet checks the exact edition, locked copies, own price and best sellable request",
    async () => {
      const id = await card("Card sheet");
      const status = (player, shiny = false) =>
        rpc(player, "market_request_card_status($1,'SSR',$2,false)", [
          id,
          shiny
        ]);
      const unavailable = { eligible: false, requestedPrice: null, best: null };
      assert.deepEqual(await status(buyer), unavailable);
      await copy(buyer, id);
      await copy(seller, id, true);
      assert.deepEqual(await status(buyer), unavailable);
      await copy(seller, id, false, true);
      assert.equal((await status(buyer, true)).eligible, true);
      assert.deepEqual(await status(buyer), unavailable);
      await copy(seller, id);
      assert.equal((await status(buyer)).eligible, true);
      const own = await create(buyer, id, 150),
        competing = await create(other, id, 120);
      const info = await status(buyer);
      assert.equal(info.requestedPrice, 150);
      assert.equal(info.best.id, competing);
      assert.equal((await status(seller)).best.id, own);
      assert.equal((await status(other)).best, null);
      assert.equal((await status(buyer, true)).requestedPrice, null);
      await cancel(buyer, own);
      await cancel(other, competing);
      await conservation();
    }
  );
  await t.test(
    "automatic refunds follow exact acquisitions, honor opt-out and group without self-refunding a sale",
    async () => {
      const initial = await balance(buyer);
      const cards = await Promise.all(
        ["Auto A", "Auto B", "Opt out"].map(name => card(name))
      );
      for (const id of cards) await copy(seller, id);
      const orders = cards.map((card_id, i) => ({
        card_id,
        price: 100 + i,
        client_key: randomUUID(),
        cancel_on_acquisition: i < 2
      }));
      const ids = await rpc(buyer, "create_market_requests($1::jsonb)", [
        JSON.stringify(orders)
      ]);
      await copy(buyer, cards[0], false, true);
      assert.equal(await balance(buyer), initial - 303);
      for (const id of cards) await copy(buyer, id);
      assert.equal(await balance(buyer), initial - 102);
      const alerts = (await rpc(buyer, "list_notifications()")).filter(
        n => n.type === "market_request_obtained"
      );
      assert.equal(alerts.length, 1);
      assert.equal(alerts[0].karaAmount, 201);
      assert.equal(alerts[0].refundCards.length, 2);
      for (const id of ids) await cancel(buyer, id);
      assert.equal(await balance(buyer), initial);
      await conservation();
    }
  );
  const board = (user, options = {}, mine = false, query = "Tools") =>
    rpc(
      user,
      "browse_market_requests(p_options=>$1::jsonb,p_mine=>$2,p_query=>$3)",
      [JSON.stringify(options), mine, query]
    );
  const manage = (user, action, items) =>
    rpc(user, "manage_market_requests($1,$2::jsonb)", [
      action,
      JSON.stringify(items)
    ]);
  const sell = (items, allowLast = false) =>
    rpc(seller, "sell_request_copies($1::jsonb,$2)", [
      JSON.stringify(items),
      allowLast
    ]);
  await t.test(
    "instant sale consent is specific to the Mystery copy",
    async () => {
      const a = await card("Mystery consent");
      const ordinary = await copy(seller, a);
      const special = await copy(seller, a);
      await db.query(
        `insert into public.mystery_special_editions(card_instance_id,card_id,auction_id,closed_at,participants)
       values($1,$2,gen_random_uuid(),now(),100)`,
        [special, a]
      );
      const id = await create(buyer, a, 90);
      const { items } = await board(seller, {}, false, "Mystery consent");
      const { copies } = items.find(row => row.id === id);
      assert.equal(copies.find(c => c.id === ordinary).isMystery, false);
      assert.equal(copies.find(c => c.id === special).isMystery, true);
      const sheet = await rpc(
        seller,
        "market_request_card_status($1,'SSR',false,false)",
        [a]
      );
      assert.equal(
        sheet.best.copies.find(c => c.id === special).isMystery,
        true
      );
      const bulk = await board(
        seller,
        { bulk: true, duplicates: true },
        false,
        "Mystery consent"
      );
      assert.equal(
        bulk.items.find(row => row.id === id).copies.find(c => c.id === special)
          .isMystery,
        true
      );
      const offer = { id, price: 90, copy_id: special };
      const warning = /REQUEST_MYSTERY_CONFIRMATION/;
      await unchanged(() => fill(seller, id, special), warning);
      await unchanged(() => sell([offer], true), warning);
      await unchanged(
        () => sell([{ ...offer, confirmed_mystery: ordinary }]),
        warning
      );
      assert.equal(await sell([{ ...offer, confirmed_mystery: special }]), 1);
      const { rows: sales } = await db.query(
        "select card_snapshot->'mysteryEdition' as origin from public.auctions where buy_request_id=$1",
        [id]
      );
      assert.equal(sales[0].origin.participants, 100);
      assert.ok(Number.isFinite(Date.parse(sales[0].origin.closedAt)));
      const { rows } = await db.query(
        "select user_id from public.user_cards where id=$1",
        [special]
      );
      assert.equal(rows[0].user_id, buyer);
    }
  );
  await t.test(
    "a banned buyer cannot sign out a seller or hide the next valid offer",
    async () => {
      await db.exec(
        "alter table auth.users add column if not exists banned_until timestamptz"
      );
      const ban = (user, active) =>
        db.query(
          "update auth.users set banned_until=case when $2 then now()+interval '1 day' else now()-interval '1 day' end where id=$1",
          [user, active]
        );
      const a = await card("Ban regression");
      const ca = await copy(seller, a);
      await copy(seller, a);
      const id = await create(buyer, a, 90);
      const fallback = await create(other, a, 80);
      const offers = async () =>
        (
          await board(
            seller,
            { bulk: true, duplicates: true, grouped: true },
            false,
            "Ban regression"
          )
        ).items.map(r => r.id);
      assert.deepEqual(await offers(), [id]);
      // Simulate a stale open offer to exercise the independent #276 guards.
      await db.exec("alter table auth.users disable trigger market_buyer_ban");
      await ban(buyer, true);
      await db.exec("alter table auth.users enable trigger market_buyer_ban");
      assert.deepEqual(await offers(), [fallback]);
      await unchanged(() => fill(seller, id, ca), /REQUEST_UNAVAILABLE/);
      await unchanged(
        () => sell([{ id, price: 90, copy_id: ca }]),
        /REQUEST_UNAVAILABLE/
      );
      await ban(buyer, false);
      assert.deepEqual(await offers(), [id]);
      await ban(seller, true);
      await unchanged(
        () => sell([{ id, price: 90, copy_id: ca }]),
        /ACCOUNT_BANNED/
      );
      await ban(seller, false);
      await cancel(buyer, id);
      await cancel(other, fallback);
      await conservation();
    }
  );
  await t.test(
    "group exact editions, preserve quotes, edit escrow by delta, renew and cancel only own matching orders",
    async () => {
      const a = await card("Tools first"),
        b = await card("Tools second");
      const ca = await copy(seller, a);
      await copy(seller, b);
      await db.query(
        "insert into public.card_franchises(card_id,franchise,position) values($1,'Tools Binder',1),($2,'Tools Binder',1)",
        [a, b]
      );
      const initial = await balance(buyer);
      const key = randomUUID();
      const id = await create(buyer, a, 70, key),
        second = await create(other, a, 80);
      const catalogue = await rpc(
        buyer,
        "get_market_request_binder_cards_page('Tools Binder')"
      );
      assert.equal(catalogue.available, 1);
      const missing = await rpc(
        buyer,
        "get_requestable_binder_cards_page('Tools Binder',false,'Tools','','',0,1,'name')"
      );
      assert.equal(missing.total, 1);
      assert.equal(missing.items[0].id, b);
      await db.query(
        "update public.user_cards set is_locked=true where user_id=$1 and card_id=$2",
        [seller, b]
      );
      assert.equal(
        (
          await rpc(
            buyer,
            "get_requestable_binder_cards_page('Tools Binder',false,'','','',0,24,'rarity')"
          )
        ).total,
        0
      );
      await db.query(
        "update public.user_cards set is_locked=false where user_id=$1 and card_id=$2",
        [seller, b]
      );
      assert.equal(catalogue.items.find(c => c.id === a).requestedPrice, 70);
      const grouped = await board(seller, { grouped: true });
      assert.equal(grouped.items.length, 1);
      assert.equal(grouped.items[0].id, second);
      assert.equal(grouped.items[0].demand, 2);
      assert.equal((await board(seller, { duplicates: true })).items.length, 0);
      await unchanged(
        () => manage(other, "cancel", [{ id, price: 70 }]),
        /REQUEST_NOT_OWNER/
      );
      await manage(buyer, "edit", [{ id, price: 70, next_price: 110 }]);
      assert.equal(await create(buyer, a, 70, key), id);
      assert.equal(await balance(buyer), initial - 110);
      await unchanged(
        () => sell([{ id, price: 70, copy_id: ca }], true),
        /REQUEST_PRICE_CHANGED/
      );
      await unchanged(
        () => sell([{ id, price: 110, copy_id: ca }]),
        /REQUEST_LAST_COPY/
      );
      await unchanged(
        () => manage(buyer, "edit", [{ id, price: 110, next_price: 500000 }]),
        /INSUFFICIENT_KARAS/
      );
      const third = await create(buyer, b, 50);
      await manage(buyer, "edit", [
        { id, price: 110, next_price: 60 },
        { id: third, price: 50, next_price: 65 }
      ]);
      assert.equal(await balance(buyer), initial - 125);
      assert.equal(
        (await board(buyer, { binder: "Tools Binder", status: "open" }, true))
          .items.length,
        2
      );
      await db.query(
        "update public.market_requests set expires_at=now()-interval '1 minute' where id=$1",
        [third]
      );
      const renewable = async () =>
        (await board(buyer, { status: "expired" }, true)).items.find(
          item => item.id === third
        )?.renewable;
      assert.equal(await renewable(), true);
      const renewal = [{ id: third, price: 65, key: randomUUID() }];
      await manage(buyer, "renew", renewal);
      await manage(buyer, "renew", renewal);
      assert.equal(await balance(buyer), initial - 125);
      assert.equal(await renewable(), false);
      const mine = await board(buyer, { status: "open" }, true);
      assert.equal(mine.items.length, 2);
      assert.equal(mine.summary.reserved, 125);
      await manage(
        buyer,
        "cancel",
        mine.items.map(({ id, price }) => ({ id, price }))
      );
      const remaining = await board(buyer, {}, true);
      assert.equal(remaining.summary.reserved, 0);
      assert.ok(!("cancelled" in remaining.summary));
      assert.ok(remaining.items.every(item => item.status !== "cancelled"));
      assert.ok(
        remaining.items.some(
          item => item.id === third && item.status === "expired"
        )
      );
      assert.deepEqual(
        (await board(buyer, { status: "cancelled" }, true)).items,
        []
      );
      await cancel(other, second);
      assert.equal(await balance(buyer), initial);
      await conservation();
    }
  );
  await t.test(
    "seller thresholds, silent higher bids and atomic duplicate sales with grouped receipts and price history",
    async () => {
      await ageSellerAlerts();
      await db.query(
        "update public.notifications set created_at=now()-interval '3 hours' where type='auction_won'"
      );
      await rpc(seller, "set_market_request_notifications(true,true,80)");
      const a = await card("Bundle first"),
        b = await card("Bundle second");
      const first = await copy(seller, a),
        second = await copy(seller, b);
      const before = (await sellerAlerts(seller)).length;
      await cancel(buyer, await create(buyer, a, 100));
      await copy(seller, a);
      await cancel(buyer, await create(buyer, a, 50));
      assert.equal((await sellerAlerts(seller)).length, before);
      const id = await create(buyer, a, 100);
      const [n] = await sellerAlerts(seller);
      assert.equal(n.karaAmount, 100);
      const better = await create(other, a, 200);
      const [improved] = await sellerAlerts(seller);
      assert.equal(improved.id, n.id);
      assert.equal(improved.karaAmount, 200);
      await cancel(other, better);
      const [bid] = await rpc(buyer, "create_market_requests($1::jsonb)", [
        JSON.stringify([
          {
            card_id: b,
            client_key: randomUUID(),
            price: 90,
            cancel_on_acquisition: true
          }
        ])
      ]);
      const lot = [
        { id, copy_id: first, price: 100 },
        { id: bid, copy_id: second, price: 90 }
      ];
      await unchanged(() => sell(lot, true), /REQUEST_LAST_COPY/);
      const spare = await copy(seller, b);
      const offeredCopies = async () =>
        (await board(seller, { duplicates: true }, false, "Bundle")).items
          .find(item => item.id === bid)
          .copies.map(copy => copy.id);
      assert.ok((await offeredCopies()).includes(second));
      await rpc(seller, "set_collection_card_locked($1,true)", [second]);
      assert.deepEqual(await offeredCopies(), [spare]);
      await unchanged(() => sell(lot), /REQUEST_COPY_UNAVAILABLE/);
      await rpc(seller, "set_collection_card_locked($1,false)", [second]);
      const previous = new Set(
        (await rpc(buyer, "list_notifications()")).map(n => n.id)
      );
      const start = await balance(seller),
        cash = await balance(buyer);
      assert.equal(await sell(lot), 2);
      assert.equal(await balance(seller), start + 181);
      assert.equal(await balance(buyer), cash);
      assert.equal(await sell(lot), 2);
      assert.equal(await balance(seller), start + 181);
      const purchases = (await rpc(buyer, "list_notifications()")).filter(
        n => !previous.has(n.id) && n.purchaseCount > 1
      );
      assert.equal(purchases.length, 1);
      assert.equal(purchases[0].purchaseCount, 2);
      assert.equal(purchases[0].requestCards.length, 2);
      assert.equal(purchases[0].karaAmount, 190);
      const history = await rpc(
        buyer,
        "market_card_sales($1,'SSR',false,false)",
        [a]
      );
      assert.equal(history[0].amount, 100);
      assert.deepEqual(
        await rpc(buyer, "market_card_sales($1,'SSR',true,false)", [a]),
        []
      );
      await conservation();
    }
  );
  await t.test(
    "quotes, personal reserves, filtered alerts and batch revalidation use exact available cards",
    async () => {
      const a = await card("Audit A"),
        b = await card("Audit B"),
        c = await card("Audit C");
      await db.query(
        "update public.cards set franchise='Audit brand' where id=$1",
        [a]
      );
      const one = await copy(seller, a);
      await copy(seller, a, true);
      await copy(seller, b);
      const save = (who, options) =>
        rpc(who, "set_market_request_notifications(true,false,10,$1::jsonb)", [
          JSON.stringify(options)
        ]);
      await save(seller, { rarities: ["LR"] });
      await rpc(
        buyer,
        "set_market_request_notifications(false,false,10,$1::jsonb)",
        [JSON.stringify({ outbid: true })]
      );
      const countNotices = async (who, type) =>
        Number(
          (
            await db.query(
              "select count(*) n from public.notifications where user_id=$1 and type=$2",
              [who, type]
            )
          ).rows[0].n
        );
      const visible = async id =>
        (
          await db.query(
            "select count(*)::int n from public.market_request_alert_items i join public.notifications n on n.id=i.notice_id where n.user_id=$1 and i.request_id=$2",
            [seller, id]
          )
        ).rows[0].n;
      const low = await create(buyer, a, 50);
      assert.equal(await visible(low), 0);
      await save(seller, { excluded: ["audit BRAND"] });
      const top = await create(other, a, 120);
      assert.equal(await visible(top), 0);
      assert.equal(await countNotices(buyer, "market_request_outbid"), 1);
      const mine = await board(
        buyer,
        { skipCategories: true },
        true,
        "Audit A"
      );
      assert.equal(mine.items[0].competing, 120);
      assert.ok(mine.summary.byRarity.SSR >= 50);
      const getQuotes = async (user, ids) =>
        rpc(user, "market_request_quotes($1::jsonb)", [
          JSON.stringify(
            ids.map(id => ({
              key: id,
              id,
              rarity: "SSR",
              evolved: false,
              shiny: false
            }))
          )
        ]);
      const quotes = await getQuotes(buyer, [a, b, c]);
      assert.deepEqual(quotes[a], { best: 120, issue: "REQUEST_ALREADY_OPEN" });
      assert.equal(quotes[b].issue, null);
      assert.equal(quotes[c].issue, "REQUEST_NO_UNLOCKED_COPY");
      const rows = await board(
        seller,
        { bulk: true, skipCategories: true, duplicates: true, ids: [low] },
        false,
        ""
      );
      assert.equal(rows.items.length, 1);
      assert.equal(rows.items[0].lockedCount, 1);
      assert.deepEqual(
        rows.items[0].copies.map(x => x.id),
        [one]
      );
      const summary = await board(
        seller,
        { grouped: true, skipCategories: true },
        false,
        "Audit A"
      );
      assert.deepEqual(summary.opportunities, { count: 1, total: 120 });
      assert.equal(summary.items[0].net, 114);
      await save(seller, { bestOnly: true, rarities: ["SSR"] });
      const high = await create(buyer, b, 100);
      const lower = await create(other, b, 75);
      assert.equal(await visible(high), 1);
      assert.equal(await visible(lower), 0);
      await manage(other, "edit", [{ id: lower, price: 75, next_price: 110 }]);
      assert.equal(await visible(lower), 1);
      assert.equal(await countNotices(buyer, "market_request_outbid"), 1);
      await cancel(other, lower);
      await cancel(other, top);
      await cancel(buyer, low);
      await cancel(buyer, high);
      await save(buyer, { outbid: false });
      const first = await create(buyer, b, 50);
      const better = await create(other, b, 55);
      assert.equal(await countNotices(buyer, "market_request_outbid"), 1);
      await cancel(other, better);
      await cancel(buyer, first);
      await conservation();
    }
  );
  await t.test(
    "account deletion refunds open requests before its deletion fence",
    async () => {
      const id = await create(buyer);
      const before = await balance(buyer);
      await db.query("select set_config('request.jwt.claim.sub','',false)");
      await db.query(
        "insert into public.account_deletion_log(user_id) values($1)",
        [buyer]
      );
      assert.equal(await balance(buyer), before + 8000);
      assert.equal(
        (
          await db.query(
            "select status from public.market_requests where id=$1",
            [id]
          )
        ).rows[0].status,
        "cancelled"
      );
      await unchanged(() => create(buyer), /ACCOUNT_DELETED/);
      await unchanged(
        () =>
          rpc(buyer, "create_market_requests($1::jsonb)", [
            JSON.stringify([
              { card_id: christmas, price: 10, client_key: randomUUID() }
            ])
          ]),
        /ACCOUNT_DELETED/
      );
      await conservation();
    }
  );
});

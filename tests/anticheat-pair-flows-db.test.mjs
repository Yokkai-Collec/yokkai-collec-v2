import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("pair flows use rolling, directional evidence and isolated, reversible holds", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const rows = async (sql, args = []) => (await db.query(sql, args)).rows;
  const one = async (sql, args = []) => (await rows(sql, args))[0];
  const users = Array.from(
    { length: 12 },
    (_, i) => `ad880000-0000-4000-8000-${String(i + 1).padStart(12, "0")}`
  );
  const [a, b, c, d, e, f, g, h] = users;
  for (const [i, id] of users.entries()) {
    await rows("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [
      id,
      JSON.stringify({ pseudo: `PairTest${i}` })
    ]);
    await rows(
      "insert into public.anticheat_network_observations(network_identity,user_id) values($1,$2)",
      [`v1:${"f".repeat(64)}`, id]
    );
  }
  await db.exec("update public.user_profiles set karas_balance=100000");
  for (const [src, dst] of [
    [a, b],
    [c, d],
    [e, f],
    [g, h]
  ]) {
    await rows(
      "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
      [src, dst]
    );
  }
  const offer = async (
    src,
    dst,
    paid,
    returned = 0,
    sent = [],
    received = []
  ) =>
    (
      await one(
        "insert into public.trade_offers(from_user,to_user,offered_karas,requested_karas,offered_card_ids,requested_card_ids) values($1,$2,$3,$4,$5,$6) returning id",
        [src, dst, paid, returned, sent, received]
      )
    ).id;
  const history = async (
    src,
    dst,
    day,
    paid,
    returned = 0,
    sent = [],
    received = []
  ) => {
    const id = await offer(src, dst, paid, returned, sent, received);
    await rows(
      "update public.trade_offers set status='accepted',updated_at=now()-$2*interval '1 day' where id=$1",
      [id, day]
    );
    return id;
  };
  const accept = async (id, user) => {
    await rows("select set_config('request.jwt.claim.sub',$1,false)", [user]);
    try {
      return (
        await one(
          "select public.respond_trade_offer_with_status($1,'accept') result",
          [id]
        )
      ).result;
    } finally {
      await db.exec("select set_config('request.jwt.claim.sub','',false)");
    }
  };
  const report = async user =>
    one(
      "select * from public.anticheat_pair_report(array[$1::uuid],clock_timestamp())",
      [user]
    );
  const run = async () => one("select public.refresh_anticheat_pairs() n");
  await t.test(
    "five transfers on three days, including reversed offers, only inside 30 days",
    async () => {
      await history(a, b, 31, 99999);
      for (let i = 1; i <= 4; i++) await history(a, b, i, 2000);
      assert.equal(await report(a), undefined);
      await history(b, a, 4, 0, 2000);
      const r = await report(a);
      assert.equal(r.donor, a);
      assert.equal(r.beneficiary, b);
      assert.equal(r.decision, "HIGH");
      assert.equal(r.evidence.karas, 10000);
      assert.equal(r.evidence.days, 4);
      assert.equal(r.evidence.sharedHits, 5);
      assert.equal(await report(b), undefined);
      assert.equal((await run()).n, 2);
      assert.equal((await run()).n, 0);
      assert.deepEqual(
        (
          await one(
            "select * from public.anticheat_pair_flows where donor=$1",
            [a]
          )
        ).evidence,
        r.evidence
      );
      assert.equal(
        (
          await one(
            "select enabled from public.anticheat_runtime_flags where flag='pair_flow_holds'"
          )
        ).enabled,
        false
      );
      assert.equal(await accept(await offer(a, b, 10), b), "accepted");
      await run();
    }
  );
  await t.test(
    "opt-in holds only the next gift, expires without spending, and respects pause",
    async () => {
      await db.exec(
        "update public.anticheat_runtime_flags set enabled=true where flag in ('pair_flow_holds','quarantine_auto_release','quarantine_enforcement')"
      );
      const id = await offer(b, a, 0, 120);
      const balance = async () =>
        one("select karas_balance from public.user_profiles where user_id=$1", [
          a
        ]);
      const before = await balance();
      assert.equal(await accept(id, a), "quarantined");
      assert.deepEqual(await balance(), before);
      const q = await one(
        "select id,reason_codes from public.anticheat_quarantines where subject_id=$1",
        [id]
      );
      assert.deepEqual(q.reason_codes, ["REPEATED_PAIR_FLOW"]);
      assert.equal(
        (
          await one(
            "select amount from public.anticheat_trade_kara_holds where quarantine_id=$1",
            [q.id]
          )
        ).amount,
        120
      );
      await rows(
        "update public.anticheat_quarantines set expires_at=now()-interval '1 minute' where id=$1",
        [q.id]
      );
      await db.exec(
        "update public.anticheat_runtime_flags set enabled=true where flag='automatic_decisions_paused'"
      );
      const expire = async () =>
        (await one("select public.expire_anticheat_pair_holds() n")).n;
      assert.equal(await expire(), 0);
      assert.equal(await accept(await offer(a, b, 20), b), "accepted");
      await run();
      await db.exec(
        "update public.anticheat_runtime_flags set enabled=false where flag='automatic_decisions_paused'"
      );
      assert.equal(await expire(), 1);
      assert.equal(await expire(), 0);
      assert.equal((await balance()).karas_balance, before.karas_balance - 20);
      assert.equal(
        (await one("select status from public.trade_offers where id=$1", [id]))
          .status,
        "cancelled"
      );
      assert.equal(
        await one(
          "select * from public.anticheat_trade_kara_holds where quarantine_id=$1",
          [q.id]
        ),
        undefined
      );
      assert.equal(
        await one("select * from public.account_sanctions"),
        undefined
      );
      assert.equal(await accept(await offer(a, b, 100, 100), b), "accepted");
      await run();
      assert.equal(await accept(await offer(b, a, 6000), a), "accepted");
      await run();
      assert.equal(await report(a), undefined);
      assert.equal(
        await one("select * from public.anticheat_pair_flows where donor=$1", [
          a
        ]),
        undefined
      );
    }
  );
  await t.test(
    "same-day burst, delayed compensation, token returns and exempt accounts",
    async () => {
      for (let i = 0; i < 6; i++) await history(c, d, 1, 3000, 10);
      assert.equal(await report(c), undefined);
      await history(c, d, 2, 3000, 10);
      await history(c, d, 3, 3000, 10);
      assert.equal((await report(c)).decision, "HIGH");
      await rows(
        "insert into public.anticheat_account_exemptions(user_id,reason) values($1,'test exception')",
        [d]
      );
      assert.equal(await report(c), undefined);
      for (let i = 0; i < 5; i++) await history(g, h, i + 1, 3000);
      await history(h, g, 0, 15000);
      assert.equal(await report(g), undefined);
    }
  );
  await t.test(
    "small mixed returns are valued only with enough independent sales of the same variant",
    async () => {
      const { id: catalog } = await one(
        "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values('test','pair-fair','Pair','Test','Test','C','https://example.invalid/test.png') returning id"
      );
      for (let i = 1; i <= 5; i++) {
        const { id } = await one(
          "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'C') returning id",
          [f, catalog]
        );
        await history(e, f, i, 2500, 0, [], [id]);
      }
      const sparse = await report(e);
      assert.equal(sparse.decision, "WATCH");
      assert.equal(sparse.evidence.missingPrices, 5);
      const sale = async (i, price, shiny = false) =>
        rows(
          `insert into public.auctions(seller_id,buyer_id,duration_minutes,ends_at,status,current_price,card_snapshot)
       values($1,$2,60,now()-interval '2 days','sold',$3,jsonb_build_object('id',$4::uuid,'rarity','C','shiny',$5::boolean))`,
          [users[i % 3], users[8 + (i % 3)], price, catalog, shiny]
        );
      for (let i = 0; i < 4; i++) await sale(i, 100);
      await sale(4, 100, true);
      assert.equal((await report(e)).decision, "WATCH");
      await sale(5, 5000);
      const priced = await report(e);
      assert.equal(priced.decision, "HIGH");
      assert.equal(priced.evidence.compensation, 500);
      for (let i = 6; i < 11; i++) await sale(i, 2500);
      assert.equal(await report(e), undefined);
    }
  );
  await t.test(
    "rapid pack transfers, token payments and direction in the admin report",
    async () => {
      const [donor, recipient, admin] = users.slice(8);
      await db.exec(
        "alter table auth.users add column email text,add column banned_until timestamptz"
      );
      await rows("insert into public.admin_users(user_id) values($1)", [admin]);
      await rows(
        "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
        [donor, recipient]
      );
      const { id: catalog } = await one(
        "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values('test','pair-fast','Pair fast','Test','Test','LR','https://example.invalid/test.png') returning id"
      );
      const { id: pack } = await one(
        "insert into public.regular_pack_openings(opened_by,source) values($1,'timed') returning id",
        [donor]
      );
      for (let i = 1; i <= 10; i++) {
        const cards = await rows(
          "insert into public.user_cards(user_id,card_id,rarity) select $1,$2,'LR' from generate_series(1,5) returning id",
          [donor, catalog]
        );
        const ids = cards.map(card => card.id);
        await rows(
          `insert into public.regular_pack_opening_cards(card_instance_id,pack_opening_id,card_id,original_owner_id,recorded_at)
        select cid,$2,$3,$4,now()-$5*interval '1 day'-interval '5 minutes' from unnest($1::uuid[]) cid`,
          [ids, pack, catalog, donor, i]
        );
        await history(donor, recipient, i, 0, 0, ids);
      }
      await run();
      const r = await report(donor);
      assert.equal(r.decision, "VERY_HIGH");
      assert.equal(r.evidence.fastCards, 50);
      assert.equal(r.evidence.rapid, true);
      await rows("select set_config('request.jwt.claim.sub',$1,false)", [
        admin
      ]);
      try {
        for (const target of [donor, recipient]) {
          const { data } = await one(
            "select public.admin_list_anticheat_related_accounts($1) data",
            [target]
          );
          assert.deepEqual(
            data.accounts.find(
              a => a.userId === (target === donor ? recipient : donor)
            ).pairFlows,
            [
              {
                toSubject: target === recipient,
                level: "VERY_HIGH",
                hits: 10,
                days: 10
              }
            ]
          );
        }
      } finally {
        await db.exec("select set_config('request.jwt.claim.sub','',false)");
      }
      assert.equal(
        await accept(await offer(donor, recipient, 5000, 10), recipient),
        "quarantined"
      );
      assert.equal(
        await one("select * from public.account_sanctions"),
        undefined
      );
    }
  );
  await t.test(
    "no client can query private pair evidence or run maintenance",
    async () => {
      for (const role of ["anon", "authenticated", "service_role"]) {
        const access = await one(
          `select has_table_privilege($1,'public.anticheat_pair_flows','SELECT') as readable,
      has_function_privilege($1,'public.anticheat_pair_report(uuid[],timestamptz)','EXECUTE') as report,
      has_function_privilege($1,'public.refresh_anticheat_pairs()','EXECUTE') as worker`,
          [role]
        );
        assert.deepEqual(access, {
          readable: false,
          report: false,
          worker: false
        });
      }
    }
  );
});

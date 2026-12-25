import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("pack verification is server-only, session-bound, atomic and independent of sanctions", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const user = "10000000-0000-4000-8000-000000000001";
  const other = "10000000-0000-4000-8000-000000000002";
  const solo = "10000000-0000-4000-8000-000000000003";
  const session = "20000000-0000-4000-8000-000000000001";
  const second = "20000000-0000-4000-8000-000000000002";
  const one = async (sql, args = []) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const role = async name => db.exec("reset role; set role " + name);
  const login = async (s = session, player = user) => {
    await role("authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [player, JSON.stringify({ session_id: s, sub: player })]
    );
  };
  const invoke = (
    step,
    ref = null,
    kind = "regular",
    s = session,
    player = user
  ) =>
    one("select public.pack_verification_step($1,$2,$3,$4,$5)", [
      player,
      s,
      kind,
      step,
      ref
    ]);
  const draw = () => one("select public.open_regular_pack()");
  const required = /PACK_VERIFICATION_REQUIRED/;
  // When #311 runs on its own, model the private output of the #309 detector.
  // A Discord receipt on its own must never put an account under verification.
  await db.exec(`
    insert into auth.users(id,raw_user_meta_data) values ('${user}','{"pseudo":"PackGuardA"}'),('${other}','{"pseudo":"PackGuardB"}');
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
      select 'guard-'||r,r,'ANIME/MANGA','Timer',r::public.card_rarity,'https://example.test/card.png','test'
      from unnest(array['C','R','SR','SSR','LR']) r;
    update public.user_profiles set bonus_regular_packs=40;
    insert into public.anticheat_events(event_type,actor_user_id,counterparty_user_id,subject_id,metadata)
      values('anticheat_operational_alert','${other}','${user}',gen_random_uuid(),'{"category":"PACK_SYNC_REVIEW","reviewScore":100}');
  `);
  assert.equal(await one("select public.pack_review_priority($1)", [user]), 0);
  await db.exec(`
    create table if not exists public.pack_review_priorities(
      player uuid, score integer, observed_at timestamptz, primary key(player,score));
    insert into public.pack_review_priorities values
      ('${user}',100,now()),('${other}',100,now());
  `);
  await login();
  assert.equal((await draw()).length, 5, "switch defaults off");
  await db.exec(
    "reset role; update public.pack_verification_policy set enabled=true"
  );
  const totals = () =>
    one(`select jsonb_build_array(
    (select count(*) from public.user_cards),
    (select count(*) from public.regular_pack_openings),
    (select count(*) from public.decision_packs),
    (select to_jsonb(p) from public.user_profiles p where user_id='${user}'),
    (select to_jsonb(p) from public.regular_pack_lr_pity p where user_id='${user}'),
    (select count(*) from public.anticheat_cases))`);
  const before = await totals();
  await login();
  await assert.rejects(invoke("start"), /permission denied/);
  await assert.rejects(
    db.exec("select * from public.pack_verifications"),
    /permission denied/
  );
  for (const sql of [
    "open_regular_pack()",
    "open_regular_packs(5)",
    "open_regular_packs(10)",
    "open_gold_pack()",
    "open_tree_ssr_pack(1)",
    "open_decision_pack()",
    "open_blackout_booster(gen_random_uuid())",
    "open_christmas_booster(gen_random_uuid())",
    "open_gta_sunset_booster(current_date)"
  ])
    await assert.rejects(one("select public." + sql), required, sql);
  await db.exec("reset role");
  assert.deepEqual(await totals(), before);
  await role("service_role");
  const nonce = await invoke("start");
  assert.ok(nonce);
  assert.equal(await invoke("start"), null);
  assert.equal(await invoke("approve", nonce), null);
  assert.equal(await invoke("submit", nonce, "gold"), null);
  assert.equal(await invoke("submit", nonce, "regular", second), null);
  assert.equal(await invoke("submit", nonce), nonce);
  assert.equal(await invoke("submit", nonce), null);
  assert.equal(await invoke("approve", nonce), nonce);
  assert.equal(await invoke("approve", nonce), null);
  await login(second);
  await assert.rejects(draw(), required);
  await login(session, other);
  await assert.rejects(draw(), required);
  await login();
  await assert.rejects(one("select public.open_decision_pack()"), required);
  await db.exec("begin");
  assert.equal((await draw()).length, 5);
  await db.exec("rollback");
  assert.equal((await one("select public.open_regular_packs(10)")).length, 50);
  await assert.rejects(draw(), required);
  await role("service_role");
  assert.equal(
    await invoke("approve", nonce),
    null,
    "cannot resurrect consumed grant"
  );
  await db.exec(
    "reset role; update public.pack_verifications set issued_at=now()-interval '10 minutes'"
  );
  const newRef = await invoke("start");
  assert.equal(await invoke("submit", newRef), newRef);
  assert.equal(await invoke("approve", newRef), newRef);
  await db.exec(
    "update public.pack_verifications set approved_until=now()-interval '1 second'"
  );
  await login();
  await assert.rejects(draw(), required);
  await db.exec("reset role");
  await db.query(
    "insert into public.anticheat_account_exemptions(user_id,reason) values ($1,'Test exemption')",
    [user]
  );
  await login();
  assert.equal((await draw()).length, 5);

  await db.exec(`reset role;
    insert into auth.users(id,raw_user_meta_data) values ('${solo}','{"pseudo":"PackGuardC"}');
    update public.user_profiles set bonus_regular_packs=10 where user_id='${solo}';
    insert into public.pack_review_priorities values ('${solo}',100,now()-interval '25 hours');`);
  await login(session, solo);
  assert.equal((await draw()).length, 5, "old alerts do not affect a player");
  const signal = async score => {
    await db.exec("reset role");
    await db.query(
      "insert into public.pack_review_priorities values ($1,$2,now())",
      [solo, score]
    );
    await login(session, solo);
  };
  await signal(59);
  assert.equal((await draw()).length, 5);
  await signal(70);
  await assert.rejects(draw(), required);
  await role("service_role");
  const step = (name, ref = null) =>
    invoke(name, ref, "regular", session, solo);
  const challenge = await step("start");
  assert.ok(challenge);
  assert.equal(await step("submit", challenge), challenge);
  assert.equal(await step("approve", challenge), challenge);
  await login(session, solo);
  assert.equal((await draw()).length, 5);
  assert.equal(
    (await draw()).length,
    5,
    "same risk and session reuse the cooldown"
  );
  await login(second, solo);
  await assert.rejects(draw(), required);
  await signal(85);
  await assert.rejects(draw(), required, "a higher score ends the cooldown");
  await db.exec("reset role");
  await db.query(
    "update public.pack_review_priorities set observed_at=now()-interval '24 hours' where player=$1 and score=85",
    [solo]
  );
  assert.equal(
    await one("select public.pack_review_priority($1)", [solo]),
    70,
    "an expired peak does not hide a lower active score"
  );
  await signal(90);
  await assert.rejects(draw(), required);
  await db.exec(
    "reset role; update public.pack_verification_policy set enabled=false"
  );
  await login(session, solo);
  assert.equal(
    (await draw()).length,
    5,
    "operator can immediately disable checks"
  );
});

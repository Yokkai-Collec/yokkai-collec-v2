import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";
import { replayCatalogueFixtures } from "./helpers/replay-catalogue-fixtures.mjs";
const user = "10000000-0000-4000-8000-000000000088";
test("retroactive catalogue preserves claims, hides secret conditions and unlocks existing progress", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"RetroTest"}')`,
    [user]
  );
  await db.query(
    "update public.user_achievement_stats set regular_packs_opened=100 where user_id=$1",
    [user]
  );
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [user]);
  await db.exec("set role authenticated");
  assert.equal(
    (await db.query("select public.get_achievements() result")).rows[0].result
      .length,
    11,
    "legacy reader preserves its 11-achievement contract"
  );
  const first = (
    await db.query("select public.get_achievement_catalogue() result")
  ).rows[0].result;
  assert.ok(first.length > 100);
  assert.ok(
    first.find(a => a.family === "pack-opener" && a.conditionValue === 100)
      .completedAt
  );
  const secret = first.find(a => a.id === "regret-1");
  assert.equal(secret.family, "secret");
  assert.equal(secret.conditionType, "secret");
  assert.equal(secret.description, "");
  const claimed = (
    await db.query(
      `select public.claim_catalogue_achievement('premier-rituel') result`
    )
  ).rows[0].result;
  assert.equal(claimed.reward, 10);
  await assert.rejects(
    db.query(`select public.claim_catalogue_achievement('premier-rituel')`),
    /ACHIEVEMENT_ALREADY_CLAIMED/
  );
  const second = (
    await db.query("select public.get_achievement_catalogue() result")
  ).rows[0].result;
  assert.ok(second.find(a => a.id === "premier-rituel").claimedAt);
  assert.equal(
    (await db.query("select public.get_missions() result")).rows[0].result
      .periods[0].missions.length,
    14
  );
  await db.exec("reset role");
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.user_mission_progress where user_id=$1",
          [user]
        )
      ).rows[0].n
    ),
    0
  );
});
import { readFileSync, readdirSync } from "node:fs";
import { pgliteMigrationSource } from "../scripts/replay-migrations.mjs";

test("catalogue claims never create another legacy upgrade payment", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"CataloguePayment"}')`,
    [user]
  );
  for (const table of ["user_achievements", "user_catalogue_achievements"]) {
    await db.query(
      `insert into public.${table}(user_id,achievement_id,completed_at)
      select $1,id,now() from public.achievements where id in ('eclat-inattendu','specialiste','transcendance')`,
      [user]
    );
  }
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  for (const id of ["eclat-inattendu", "specialiste", "transcendance"]) {
    const claim = (
      await db.query("select public.claim_catalogue_achievement($1) result", [
        id
      ])
    ).rows[0].result;
    assert.ok(claim.reward > 0);
    const catalogue = (
      await db.query("select public.get_achievement_catalogue() result")
    ).rows[0].result;
    assert.equal(
      catalogue.find(a => a.id === id).upgradeReward,
      0,
      `${id} was already paid in full`
    );
    await assert.rejects(
      db.query("select public.claim_achievement_upgrade($1)", [id]),
      /ACHIEVEMENT_LOCKED/
    );
  }
});

test("every legacy unlock remains claimable without completing a changed catalogue condition", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"AllLegacy"}')`,
    [user]
  );
  const legacy = (
    await db.query("select * from public.achievements order by id")
  ).rows;
  assert.equal(legacy.length, 11);
  await db.query(
    `insert into public.user_achievements(user_id,achievement_id,completed_at)
    select $1,id,'2026-11-23T00:00:00Z' from public.achievements`,
    [user]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  const catalogue = async () =>
    (await db.query("select public.get_achievement_catalogue() result")).rows[0]
      .result;
  const before = (
    await db.query(
      "select (public.get_game_info()->>'karasBalance')::integer result"
    )
  ).rows[0].result;
  let paid = 0;
  for (const old of legacy) {
    const item = (await catalogue()).find(a => a.id === old.id);
    assert.ok(item, `${old.id} must remain visible`);
    const changed = ["eclat-inattendu", "transcendance"].includes(old.id);
    assert.equal(
      Boolean(item.completedAt),
      !changed,
      `${old.id} completion must respect its actual condition`
    );
    const rpc = changed
      ? "claim_achievement_upgrade"
      : "claim_catalogue_achievement";
    assert.ok(
      item.completedAt || item.upgradeReward > 0,
      `${old.id} must offer a claim`
    );
    const claim = (await db.query(`select public.${rpc}($1) result`, [old.id]))
      .rows[0].result;
    assert.equal(claim.reward, changed ? old.karas_reward : item.karasReward);
    if (changed) assert.equal(claim.claimedAt, null);
    paid += claim.reward;
    await assert.rejects(
      db.query(`select public.${rpc}($1)`, [old.id]),
      /ACHIEVEMENT_ALREADY_CLAIMED/
    );
    const after = (await catalogue()).find(a => a.id === old.id);
    assert.equal(
      after.upgradeReward,
      0,
      `${old.id} must not expose a second payment`
    );
    if (changed) {
      assert.equal(after.completedAt, null);
      assert.equal(after.claimedAt, null);
      await assert.rejects(
        db.query("select public.claim_catalogue_achievement($1)", [old.id]),
        /ACHIEVEMENT_LOCKED/
      );
    }
  }
  await db.exec("reset role");
  await db.query(
    "insert into public.user_progress_counters values($1,'shiny_drawn',1),($1,'ssr_infinity',1)",
    [user]
  );
  await db.exec("set role authenticated");
  for (const id of ["eclat-inattendu", "transcendance"]) {
    const item = (await catalogue()).find(a => a.id === id);
    const old = legacy.find(a => a.id === id);
    assert.ok(item.completedAt);
    assert.equal(item.upgradeReward, item.karasReward - old.karas_reward);
    const claim = (
      await db.query("select public.claim_achievement_upgrade($1) result", [id])
    ).rows[0].result;
    paid += claim.reward;
    await assert.rejects(
      db.query("select public.claim_achievement_upgrade($1)", [id]),
      /ACHIEVEMENT_ALREADY_CLAIMED/
    );
  }
  const balance = (
    await db.query(
      "select (public.get_game_info()->>'karasBalance')::integer result"
    )
  ).rows[0].result;
  assert.equal(
    balance,
    before + paid,
    "wallet receives each promised amount exactly once"
  );
});
test("legacy upgrades preserve original claims and prepare exactly one player-claimed full bonus", async t => {
  const latest = "20261109190200_achievement_catalogue.sql";
  const migrations = readdirSync(
    new URL("../supabase/migrations/", import.meta.url)
  )
    .filter(n => n.endsWith(".sql") && n < latest)
    .sort();
  const { db } = await replayMigrations({ migrations });
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"LegacyBonus"}')`,
    [user]
  );
  await db.query(
    `insert into public.user_achievements values($1,'eclat-inattendu','2026-10-01T00:00:00Z','2026-10-01T01:00:00Z')`,
    [user]
  );
  const before = (
    await db.query(
      "select karas_balance from public.user_profiles where user_id=$1",
      [user]
    )
  ).rows[0].karas_balance;
  await db.exec(
    pgliteMigrationSource(
      readFileSync(
        new URL("../supabase/migrations/" + latest, import.meta.url),
        "utf8"
      )
    )
  );
  assert.equal(
    (
      await db.query(
        "select karas_balance from public.user_profiles where user_id=$1",
        [user]
      )
    ).rows[0].karas_balance,
    before,
    "migration does not credit wallets"
  );
  await db.query(`select set_config('request.jwt.claim.sub',$1,false)`, [user]);
  await db.exec("set role authenticated");
  const catalogue = (
    await db.query("select public.get_achievement_catalogue() result")
  ).rows[0].result;
  assert.equal(
    catalogue.find(a => a.id === "eclat-inattendu").upgradeReward,
    2500
  );
  const claimed = (
    await db.query(
      `select public.claim_achievement_upgrade('eclat-inattendu') result`
    )
  ).rows[0].result;
  assert.equal(claimed.reward, 2500);
  await assert.rejects(
    db.query(`select public.claim_achievement_upgrade('eclat-inattendu')`),
    /ACHIEVEMENT_ALREADY_CLAIMED/
  );
  await db.exec("reset role");
  assert.equal(
    new Date(
      (
        await db.query(
          `select claimed_at from public.user_achievements where user_id=$1 and achievement_id='eclat-inattendu'`,
          [user]
        )
      ).rows[0].claimed_at
    ).toISOString(),
    "2026-10-01T01:00:00.000Z"
  );
});
test("ownership milestones survive recycling before the first catalogue visit", async t => {
  const { db } = await replayCatalogueFixtures();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"PeakCollector"}')`,
    [user]
  );
  await db.exec(`insert into public.cards(id,source_id,nom,categorie,franchise,rarete_base,image_url,source)
 select md5('peak-'||g)::uuid,'peak-'||g,'Card '||g,'ANIME/MANGA','Fixture',(array['C','R','SR','SSR','LR'])[1+(g-1)%5]::public.card_rarity,'https://example.test/card.png','test' from generate_series(1,50) g`);
  const ids = (
    await db.query(
      `insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source_id like 'peak-%' returning id`,
      [user]
    )
  ).rows.map(r => r.id);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  await db.query("select public.discard_collection_cards($1::uuid[])", [ids]);
  const items = (
    await db.query("select public.get_achievement_catalogue() result")
  ).rows[0].result;
  assert.ok(
    items.find(a => a.family === "collector" && a.conditionValue === 50)
      .completedAt
  );
  assert.ok(items.find(a => a.family === "rarity-master").completedAt);
  assert.equal(
    items.filter(a => a.family === "completionist" && a.conditionValue === 50)
      .length,
    1,
    "legacy Specialist replaces one category tier, not a second reward"
  );
});

test("personal export includes own progress and claims without internal counterparty keys", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const other = "10000000-0000-4000-8000-000000000089";
  const request = "10000000-0000-4000-8000-000000000099";
  await db.exec(
    "create table auth.identities(user_id uuid,provider text,created_at timestamptz,updated_at timestamptz)"
  );
  await db.query(
    'insert into auth.users(id,raw_user_meta_data) values($1,\'{"pseudo":"ExportProgress"}\'),($2,\'{"pseudo":"OtherProgress"}\')',
    [user, other]
  );
  await db.query(
    "insert into public.user_progress_counters values($1,'export-test',9),($2,'other-private',7)",
    [user, other]
  );
  await db.query(
    "insert into public.user_progress_marks(user_id,metric,mark) values($1,'friend_visit',$2)",
    [user, other]
  );
  await db.query(
    "insert into public.user_catalogue_achievements values($1,'premier-rituel',now(),now())",
    [user]
  );
  await db.exec("set role service_role");
  await db.query("select public.reserve_data_export($1,$2)", [user, request]);
  const data = (
    await db.query("select public.build_data_export($1,$2) result", [
      user,
      request
    ])
  ).rows[0].result;
  assert.ok(
    data.achievement_progress.some(
      row => row.metric === "export-test" && row.value === 9
    )
  );
  assert.ok(
    data.catalogue_achievements.some(
      row => row.achievement_id === "premier-rituel" && row.claimed_at
    )
  );
  assert.deepEqual(Object.keys(data.progress_events[0]).sort(), [
    "metric",
    "recorded_at"
  ]);
  assert.doesNotMatch(
    JSON.stringify(data.achievement_progress),
    /other-private/
  );
  assert.doesNotMatch(JSON.stringify(data.progress_events), new RegExp(other));
  await assert.rejects(
    db.query("select public.build_data_export($1,$2)", [other, request]),
    /EXPORT_RESERVATION_REQUIRED/
  );
  await assert.rejects(
    db.query("select public.build_data_export_without_binders($1,$2)", [
      user,
      request
    ]),
    /permission denied/
  );
});

test("legacy Transcendence can be claimed while Evolution is incomplete", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"LegacyEvolution"}')`,
    [user]
  );
  await db.query(
    `insert into public.user_achievements(user_id,achievement_id,completed_at)
     values($1,'transcendance',now())`,
    [user]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
  await db.exec("set role authenticated");
  async function evolution() {
    const { rows } = await db.query(
      "select public.get_achievement_catalogue() result"
    );
    return rows[0].result.find(item => item.id === "transcendance");
  }
  const incomplete = await evolution();
  assert.equal(incomplete.progressCurrent, 0);
  assert.equal(incomplete.completedAt, null);
  assert.equal(incomplete.upgradeReward, 100);
  await assert.rejects(
    db.query("select public.claim_catalogue_achievement('transcendance')"),
    /ACHIEVEMENT_LOCKED/
  );

  const { rows } = await db.query(
    "select public.claim_achievement_upgrade('transcendance') result"
  );
  assert.equal(rows[0].result.reward, 100);
  assert.equal(rows[0].result.claimedAt, null);
  assert.equal((await evolution()).upgradeReward, 0);
  await assert.rejects(
    db.query("select public.claim_achievement_upgrade('transcendance')"),
    /ACHIEVEMENT_ALREADY_CLAIMED/
  );

  await db.exec("reset role");
  await db.query(
    "insert into public.user_progress_counters values($1,'ssr_infinity',1)",
    [user]
  );
  await db.exec("set role authenticated");
  const completed = await evolution();
  assert.ok(completed.completedAt);
  assert.equal(completed.upgradeReward, 900);
  const finalClaim = await db.query(
    "select public.claim_achievement_upgrade('transcendance') result"
  );
  assert.equal(finalClaim.rows[0].result.reward, 900);
  await assert.rejects(
    db.query("select public.claim_achievement_upgrade('transcendance')"),
    /ACHIEVEMENT_ALREADY_CLAIMED/
  );
});

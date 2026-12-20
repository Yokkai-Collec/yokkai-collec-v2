import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("score folds publish exact full and incremental results across batches", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.exec(`
    create temp table owners as select gen_random_uuid() id,i from generate_series(1,131) i;
    insert into auth.users(id,raw_user_meta_data) select id,jsonb_build_object('pseudo','BatchUser'||i) from owners;
    insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
      values('batch','Batch','ANIME/MANGA','SR','https://example.test/card.png','test');
    insert into public.user_cards(user_id,card_id,rarity)
      select o.id,c.id,'SR' from owners o cross join public.cards c where c.source_id='batch';
    select public.refresh_catalogue_links_cache();
    update public.license_score_state set links_version=-1;
  `);
  const fold = async expected => {
    await db.exec(
      "select public.fold_collection_score_changes(); select public.fold_license_score_changes()"
    );
    for (const table of [
      "collection_scores",
      "license_progress_scores",
      "collection_score_changes",
      "license_score_changes"
    ]) {
      const { rows } = await db.query(
        "select count(distinct user_id)::int n from public." +
          table +
          " join owners on owners.id=user_id"
      );
      assert.equal(rows[0].n, table.endsWith("changes") ? 0 : expected, table);
    }
    assert.deepEqual(
      (
        await db.query(
          "select * from public.license_progress_totals(null) except select * from public.license_progress_scores"
        )
      ).rows,
      []
    );
  };
  await fold(131);
  await db.exec(
    "delete from public.user_cards where user_id in (select id from owners where i%2=1)"
  );
  await fold(65);
  await fold(65);
});

test("cron failures clear on successful retry and ignore running attempts", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const monitor = readFileSync(
    new URL("../ops/monitor/yokkai-monitor", import.meta.url),
    "utf8"
  );
  const sql = monitor.match(/CRON_FAILURES = """([^"]+)"""/)[1];
  await db.exec(`
    alter table cron.job_run_details add column if not exists status text;
    alter table cron.job_run_details add column if not exists jobid bigint;
    select cron.schedule('retry-test','* * * * *','select 1');
  `);
  for (const [status, count] of [
    ["failed", 1],
    ["failed", 2],
    ["running", 2],
    ["succeeded", 0],
    ["failed", 1]
  ]) {
    await db.query(
      "insert into cron.job_run_details(jobid,status,start_time) select jobid,$1,now() from cron.job where jobname='retry-test'",
      [status]
    );
    const { rows } = await db.query(sql);
    assert.equal(Number(rows[0]?.count ?? 0), count);
  }
});

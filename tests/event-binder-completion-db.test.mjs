import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import {
  pgliteMigrationSource,
  replayMigrations
} from "../scripts/replay-migrations.mjs";

test("Blackout has its own binder and event editions stay visible without blocking an ordinary completion", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261201010000_event_binder_completion.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  t.after(() => db.close());
  // Reproduce the historical line endings still stored on the production VPS.
  for (const signature of [
    "public.get_friend_panini_albums_page(uuid,text,text,integer,integer)",
    "public.get_friend_panini_album_cards_page(uuid,text,text,text,boolean,integer,integer,text)",
    "public.get_license_leaderboard(text,integer,integer,text,boolean)"
  ]) {
    const { definition } = (
      await db.query("select pg_get_functiondef($1::regprocedure) definition", [
        signature
      ])
    ).rows[0];
    await db.exec(definition.replaceAll("\n", "\r\n"));
    const { hasCrLf } = (
      await db.query(
        'select strpos(prosrc, chr(13) || chr(10)) > 0 as "hasCrLf" from pg_proc where oid=$1::regprocedure',
        [signature]
      )
    ).rows[0];
    assert.equal(hasCrLf, true, signature);
  }
  await db.exec(
    pgliteMigrationSource(readFileSync(new URL(migration, directory), "utf8"))
  );
  const player = "a9410000-0000-4000-8000-000000000001";
  const license = "Fixture License";
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values ($1,$2)",
    [player, JSON.stringify({ pseudo: "EventBinderTest" })]
  );
  await db.exec(`
    delete from public.cards where source='manual' and source_id like 'blackout-%';
    insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url,event_only)
    values ('test','base-regular','Ordinary card','ANIME/MANGA','Fixture License','C','/regular.webp',false),
      ('manual','blackout-fixture-unowned','A Blackout edition','ANIME/MANGA','Fixture License','LR','/blackout.webp',true),
      ('manual','blackout-fixture-owned','Owned Blackout edition','ANIME/MANGA','Event-only License','LR','/owned.webp',true),
      ('test','new-event-fixture','Future event edition','ANIME/MANGA','Fixture License','SSR','/future.webp',true);
  `);
  await db.query(
    `
    insert into public.user_cards(user_id,card_id,rarity)
    select $1,id,rarete_base from public.cards cross join generate_series(1,2)
    where source_id in ('base-regular','new-event-fixture','blackout-fixture-owned')
  `,
    [player]
  );
  const read = async (statement, args = []) =>
    (await db.query(statement, args)).rows[0].value;
  const stableList = query =>
    read(
      "select public.get_binder_albums_page(null,$1,'ANIME/MANGA',false,0,72) value",
      [query]
    );
  const legacyList = query =>
    read(
      "select public.get_panini_albums_page($1,'ANIME/MANGA',0,72,false) value",
      [query]
    );
  const progress = ({ total, owned, percent }) => ({ total, owned, percent });
  const stableCards = (
    key,
    ownedOnly = false,
    offset = 0,
    limit = 24,
    query = ""
  ) =>
    read(
      "select public.get_binder_cards_page(null,$1,$5,'','',$2,$3,$4,'rarity') value",
      [key, ownedOnly, offset, limit, query]
    );
  const legacyCards = name =>
    read("select public.get_panini_album_cards_page($1) value", [name]);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    player
  ]);

  for (const cacheState of ["stale", "fresh"]) {
    if (cacheState === "fresh") {
      await db.exec(
        "select public.refresh_catalogue_links_cache(); select public.fold_license_score_changes()"
      );
    }
    await db.exec("set role authenticated");
    const regular = (await stableList(license)).items[0];
    const blackout = (await stableList("Blackout")).items[0];
    assert.equal(blackout.license, "Blackout");
    assert.notEqual(regular.binderKey, blackout.binderKey);
    assert.deepEqual(progress(regular), { total: 1, owned: 1, percent: 100 });
    assert.deepEqual(progress(blackout), { total: 2, owned: 1, percent: 50 });
    assert.deepEqual(
      progress((await legacyList(license)).items[0]),
      progress(regular)
    );
    assert.deepEqual(
      progress((await legacyList("Blackout")).items[0]),
      progress(blackout)
    );
    assert.deepEqual(
      progress((await stableList("Event-only License")).items[0]),
      { total: 0, owned: 0, percent: 0 }
    );

    const page = await stableCards(regular.binderKey);
    assert.deepEqual(
      page.items.map(({ name, countsForCompletion }) => [
        name,
        countsForCompletion
      ]),
      [
        ["ORDINARY CARD", undefined],
        ["A BLACKOUT EDITION", false],
        ["FUTURE EVENT EDITION", false]
      ]
    );
    assert.deepEqual(
      [page.binderOwned, page.binderTotal, page.total],
      [1, 1, 3]
    );
    assert.deepEqual(
      (await legacyCards(license)).items.map(item => item.name),
      page.items.map(item => item.name)
    );
    assert.deepEqual(
      (await stableCards(regular.binderKey, true)).items.map(item => item.name),
      ["ORDINARY CARD", "FUTURE EVENT EDITION"]
    );
    assert.equal(
      (await stableCards(regular.binderKey, false, 1, 1)).items[0]
        .countsForCompletion,
      false
    );
    const search = await stableCards(
      regular.binderKey,
      false,
      0,
      24,
      "Blackout"
    );
    assert.deepEqual(
      [search.binderOwned, search.binderTotal, search.total],
      [1, 1, 1]
    );

    const eventPage = await stableCards(blackout.binderKey);
    assert.deepEqual(
      [eventPage.binderOwned, eventPage.binderTotal, eventPage.total],
      [1, 2, 2]
    );
    assert.ok(
      eventPage.items.every(item => item.countsForCompletion === undefined)
    );
    assert.deepEqual(
      (await legacyCards("Blackout")).items.map(item => item.id),
      eventPage.items.map(item => item.id)
    );
    const metadata = await read(
      "select public.get_card_binder_metadata(array[$1]::uuid[]) value",
      [eventPage.items[0].id]
    );
    assert.deepEqual(
      Object.fromEntries(
        metadata[0].binders.map(b => [b.name, b.countsForCompletion])
      ),
      { "Fixture License": false, Blackout: true }
    );
    const completed = await read(
      "select public.get_binder_albums_page(null,'','',false,0,72,true) value"
    );
    assert.deepEqual(
      completed.items.map(item => item.license),
      [license]
    );
    for (const key of [
      "global:progress-score",
      "global:progress-score:legacy",
      "global:completed"
    ]) {
      const ranking = await read(
        "select public.get_license_leaderboard($1) value",
        [key]
      );
      assert.equal(ranking.mine.completedLicenses, 1);
    }
    const ranking = await read(
      "select public.get_license_leaderboard($1) value",
      [regular.binderKey]
    );
    assert.equal(ranking.binder.total, 1);
    assert.equal(ranking.mine.value, 1);
    const eventRanking = await read(
      "select public.get_license_leaderboard($1) value",
      [blackout.binderKey]
    );
    assert.equal(eventRanking.binder.total, 2);
    assert.equal(eventRanking.mine.value, 1);
    await db.exec("reset role");
  }

  await db.exec(
    "update public.cards set event_only=false where source_id='new-event-fixture'"
  );
  const updated = (await stableList(license)).items[0];
  assert.deepEqual(progress(updated), { total: 2, owned: 2, percent: 100 });
});

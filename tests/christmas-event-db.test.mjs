import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";
import { replayCatalogueFixtures } from "./helpers/replay-catalogue-fixtures.mjs";

test("Christmas hides Advent gifts, grants each reward once and reserves guaranteed boosters", async t => {
  const { db } = await replayCatalogueFixtures();
  t.after(() => db.close());
  const roster = JSON.parse(
    readFileSync(
      new URL("../data/christmas-cards.json", import.meta.url),
      "utf8"
    )
  );
  const { rows: schedule } = await db.query(`
    select public.christmas_reset_at(starts_on) = timestamptz '2026-12-10 20:00 Europe/Paris' as opens,
           public.christmas_reset_at(starts_on + 14) = timestamptz '2026-12-24 20:00 Europe/Paris' as final_door,
           public.christmas_reset_at(ends_on) = timestamptz '2026-12-25 20:00 Europe/Paris' as closes
    from public.christmas_event
  `);
  assert.deepEqual(schedule, [{ opens: true, final_door: true, closes: true }]);
  await db.exec(`
    begin;
    update public.christmas_event
    set starts_on = current_date + 2, ends_on = current_date + 17;
    select set_config('request.jwt.claim.sub', '09110000-0000-4000-8000-000000000001', true);
    select public.publish_christmas_cards();
  `);
  assert.deepEqual(
    (
      await db.query(
        "select public.get_christmas_event() as event, public.get_christmas_tree() as tree"
      )
    ).rows,
    [{ event: null, tree: null }]
  );
  await db.exec("savepoint prelaunch_chat");
  await assert.rejects(
    db.exec("select public.get_christmas_tree_chat()"),
    /CHRISTMAS_CLOSED/
  );
  await db.exec("rollback to prelaunch_chat");
  assert.equal(
    (
      await db.query(
        "select * from public.catalogue_event_binder_links where display_name='Christmas'"
      )
    ).rows.length,
    0
  );
  await db.exec("rollback");
  for (const card of roster) {
    await db.query(
      `insert into public.cards(source, source_id, nom, categorie, franchise, rarete_base, image_url)
      values ($1,$2,$3,$4,$5,$6,$7) on conflict (source, source_id) do nothing`,
      [
        card.baseSource,
        card.baseId,
        card.name.replace(/ \(Christmas\)$/, ""),
        card.category,
        card.anime ?? null,
        card.rarity,
        card.image
      ]
    );
  }
  await db.exec(
    readFileSync(
      new URL("../supabase/recipes/christmas_preview.sql", import.meta.url),
      "utf8"
    )
  );
  const { rows: editions } = await db.query(
    `select c.source_id as id, c.nom as name, c.image_url as image, c.rarete_base as rarity
     from public.catalogue_event_binder_links l join public.cards c on c.id=l.card_id
     where l.display_name='Christmas' order by c.source_id`
  );
  assert.deepEqual(
    editions,
    roster
      .map(({ id, name, image, rarity }) => ({
        id,
        name: name.toUpperCase(),
        image,
        rarity
      }))
      .sort((a, b) => a.id.localeCompare(b.id))
  );
  await db.exec(`
    insert into public.cards(source, source_id, nom, categorie, franchise, rarete_base, image_url, event_only)
    values ('manual', 'blackout-test-reward', 'Blackout Test Reward', 'Anime', 'Test', 'LR', '/blackout.webp', true),
      ('manual', 'gta-sunset-test-reward', 'Sunset Test Reward', 'VIDEO GAMES', 'Test', 'LR', '/sunset.webp', true),
      ('manual', 'advent-test-common', 'Advent Test Common', 'Anime', 'Test', 'C', '/common.webp', false),
      ('manual', 'advent-test-rare', 'Advent Test Rare', 'Anime', 'Test', 'R', '/rare.webp', false),
      ('manual', 'advent-test-super-rare', 'Advent Test Super Rare', 'Anime', 'Test', 'SR', '/sr.webp', false),
      ('manual', 'tree-test-ssr-1', 'Tree Test SSR 1', 'Anime', 'Test', 'SSR', '/ssr-1.webp', false),
      ('manual', 'tree-test-ssr-2', 'Tree Test SSR 2', 'Anime', 'Test', 'SSR', '/ssr-2.webp', false)
    on conflict (source, source_id) do nothing;
  `);
  await db.exec(
    readFileSync(new URL("./sql/christmas-event.sql", import.meta.url), "utf8")
  );
  await db.exec(
    readFileSync(new URL("./sql/christmas-tree.sql", import.meta.url), "utf8")
  );
});

test("Advent reward changes preserve gifts that were already claimed", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const change = "20261204192300_christmas_advent_calendar_rewards.sql";
  const variety = "20261204192500_christmas_advent_reward_variety.sql";
  const gold = "20261204192800_christmas_gold_pack.sql";
  const treeSsr = "20261204192900_christmas_tree_ssr_reserve.sql";
  const files = readdirSync(directory)
    .filter(name => name.endsWith(".sql"))
    .sort();
  const migrations = files.filter(name => name < change);
  const { db } = await replayMigrations({ migrations });
  t.after(() => db.close());

  const player = "09110000-0000-4000-8000-000000000001";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
    values($1, '{"pseudo":"AventLegacy"}')`,
    [player]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    player
  ]);
  await db.exec(`insert into public.christmas_event(starts_on,ends_on)
    values(public.christmas_day(now())-14,public.christmas_day(now())+1)`);

  const claim = day =>
    db.query(
      "select public.christmas_event_action('gift',$1,gen_random_uuid())",
      [day]
    );
  const readState = async () =>
    (
      await db.query(
        `select
    (public.get_christmas_event()->'gifts') as gifts,
    (select karas_balance from public.user_profiles where user_id=$1) as karas,
    (select bonus_regular_packs from public.user_profiles where user_id=$1) as packs,
    public.christmas_decision_pack_balance($1) as decisions`,
        [player]
      )
    ).rows[0];

  const claimedDays = [1, 3, 5, 6, 8, 10, 11, 13, 14, 15];
  for (const day of claimedDays) await claim(day);
  const before = await readState();
  assert.deepEqual(
    [1, 5, 10, 11].map(day => before.gifts[day - 1].reward.kind),
    ["regular", "cosmetic", "decision", "karas"]
  );

  for (const name of files.filter(name => name >= change && name <= variety))
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  for (const day of claimedDays) await claim(day);
  assert.deepEqual(await readState(), before);

  await db.exec(readFileSync(new URL(gold, directory), "utf8"));
  const migrated = await readState();
  assert.deepEqual(migrated, { ...before, packs: before.packs - 1 });
  assert.equal(
    (
      await db.query(
        "select public.get_christmas_event()->>'goldPacks' as count"
      )
    ).rows[0].count,
    "1"
  );
  await db.query(
    `insert into public.christmas_tree_milestone_claims (user_id, milestone, regular_pack_pending)
     values ($1, 50, true), ($1, 75, false)`,
    [player]
  );
  await db.query(
    "update public.user_profiles set bonus_regular_packs = bonus_regular_packs + 1 where user_id = $1",
    [player]
  );
  await db.exec(readFileSync(new URL(treeSsr, directory), "utf8"));
  assert.deepEqual(await readState(), migrated);
  assert.deepEqual(
    (
      await db.query(
        "select public.get_christmas_event()->'treeSsrPacks' as packs"
      )
    ).rows[0].packs,
    [1]
  );
});

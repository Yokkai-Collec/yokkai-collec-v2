import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Christmas hides Advent gifts, grants each reward once and reserves guaranteed boosters", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const roster = JSON.parse(
    readFileSync(
      new URL("../data/christmas-cards.json", import.meta.url),
      "utf8"
    )
  );
  await db.exec(`
    begin;
    insert into public.christmas_event(starts_on, ends_on)
    values (current_date + 2, current_date + 17);
    select public.publish_christmas_cards();
  `);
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

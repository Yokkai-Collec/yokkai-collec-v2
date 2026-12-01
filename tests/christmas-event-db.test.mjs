import test from "node:test";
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

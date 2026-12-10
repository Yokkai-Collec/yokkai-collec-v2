import { replayMigrations } from "../../scripts/replay-migrations.mjs";

export async function replayCatalogueFixtures() {
  const { db } = await replayMigrations();
  try {
    // Migrations can publish live seasonal rosters during replay. These
    // catalogue tests seed their own cards and need the same baseline all year.
    await db.exec(`
      delete from public.cards
      where source = 'manual' and event_only and (source_id like 'blackout-%' or source_id like 'christmas-%')
    `);
    return { db };
  } catch (error) {
    await db.close();
    throw error;
  }
}

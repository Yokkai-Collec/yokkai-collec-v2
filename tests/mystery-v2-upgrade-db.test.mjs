import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import {
  replayMigrations,
  pgliteMigrationSource
} from "../scripts/replay-migrations.mjs";

const directory = new URL("../supabase/migrations/", import.meta.url);
const bridge = "20261224230000_mystery_v2_daily_upgrade.sql";
const files = readdirSync(directory)
  .filter(name => name.endsWith(".sql"))
  .sort();
const migration = name =>
  pgliteMigrationSource(readFileSync(new URL(name, directory), "utf8"));

test("Upgrade two-slot Mystery V2 between rounds, keeping existing certificates and 48-hour choices", t =>
  upgrade(t, false));
test("An interrupted preview recovers missing certificates only for awarded V2 copies", t =>
  upgrade(t, true));

async function upgrade(t, interrupted) {
  const { db } = await replayMigrations({
    withAuthIdentities: true,
    migrations: files.filter(name => name < bridge)
  });
  t.after(() => db.close());
  const value = async (sql, ...args) =>
    Object.values((await db.query(sql, args)).rows[0])[0];
  const winner = await value(`insert into auth.users(id,raw_user_meta_data)
    select gen_random_uuid(),jsonb_build_object('pseudo','Upgrade'||i) from generate_series(1,100) i returning id`);
  await value("select set_config('request.jwt.claim.sub',$1,false)", winner);
  await db.exec(`
    update public.discord_commerce_status set oauth_valid=true,oauth_validated_at=now();
    update public.event_runtime_config set enabled=true,mystery_v2_enabled=true;
    update public.user_profiles set karas_balance=6830 where user_id=auth.uid();
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
      select 'legacy-lr-'||i,'Prize '||i,'Anime','Legacy','LR','https://example.test/card.png','test',false
      from generate_series(1,2) i;
  `);
  const open = async day => {
    const id = await value(
      `insert into public.auctions(is_mystery,mystery_day,mystery_slot,
      starting_price,current_price,duration_minutes,ends_at,buyer_id)
      values(true,$1,20,50,850,900,now()+interval '1 hour',auth.uid()) returning id`,
      day
    );
    await db.query(
      `insert into public.mystery_v2_rounds(auction_id,edition,misses,category,license)
      select $1,'legendary',0,categorie,franchise from public.cards where source_id='legacy-lr-1'`,
      [id]
    );
    await db.query(
      `insert into public.bids(auction_id,bidder_id,amount)
      select $1,user_id,50 from public.user_profiles`,
      [id]
    );
    return id;
  };
  const settle = async id => {
    await db.query(
      "update public.auctions set ends_at=now()-interval '1 minute' where id=$1",
      [id]
    );
    await value("select public.close_mystery_v2($1)", id);
    assert.equal(
      await value("select status from public.auctions where id=$1", id),
      "sold"
    );
  };
  const pending = () => value("select public.my_pending_mystery_choices()");
  const balance = () =>
    value(
      "select karas_balance from public.user_profiles where user_id=auth.uid()"
    );
  const certificate = id =>
    value(
      "select public.get_mystery_certificate(card_instance_id) from public.auctions where id=$1",
      id
    );
  const first = await open("2026-12-21");
  if (interrupted)
    await db.exec(
      "drop trigger stamp_mystery_special_edition on public.auctions"
    );
  await settle(first);
  await value("select public.choose_mystery_card($1,0)", first);
  const issued = await certificate(first);
  if (interrupted) assert.equal(issued, null);
  else assert.equal(issued.serial, 1);
  const second = await open("2026-12-22");
  await assert.rejects(
    db.exec(migration(bridge)),
    /MYSTERY_V2_ROUND_IN_PROGRESS/
  );
  await db.exec("rollback");
  assert.equal(
    await value("select status from public.auctions where id=$1", second),
    "active"
  );
  await settle(second);
  const [before] = await pending();
  assert.equal(before.options.length, 2);
  assert.equal(before.id, second);
  const streak = () =>
    value("select mystery_shiny_misses from public.event_runtime_config");
  const oldStreak = await streak();
  for (const name of files.filter(name => name >= bridge))
    await db.exec(migration(name));
  const [{ serverNow, ...after }] = await pending();
  assert.ok(Number.isFinite(Date.parse(serverNow)));
  assert.deepEqual(after, before);
  assert.equal(await balance(), 6830);
  assert.equal(await streak(), oldStreak);
  if (interrupted) {
    const restored = await certificate(first);
    assert.equal(restored.serial, 1);
    assert.equal(restored.participants, 100);
    assert.equal(
      await value("select count(*)::int from public.mystery_special_editions"),
      1
    );
    assert.equal(
      await value(
        "select card_snapshot #>> '{mysteryEdition,participants}' from public.auctions where id=$1",
        first
      ),
      "100"
    );
  } else assert.deepEqual(await certificate(first), issued);
  const card = await value(
    "select card_snapshot->>'id' from public.auctions where id=$1",
    first
  );
  const pick = before.options.findIndex(c => c.id === card);
  assert.notEqual(pick, -1);
  assert.equal(
    await value("select public.choose_mystery_card($1,$2)", second, pick),
    pick
  );
  assert.equal(
    await value("select public.choose_mystery_card($1,$2)", second, 1 - pick),
    pick
  );
  assert.equal((await certificate(second)).serial, 2);
  assert.equal((await certificate(first)).serial, 1);
  assert.equal(
    await value(
      "select count(*)::int from public.user_cards where user_id=auth.uid()"
    ),
    2
  );
  assert.deepEqual(await pending(), []);
  assert.equal(await balance(), 6830);
  assert.equal(
    await value(
      "select extract(epoch from finishes-starts)::int from public.mystery_auction_window('2099-01-08 12:00+00')"
    ),
    9 * 3600
  );
}

import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("100% rewards survive transfers and use required cards only, including historical completions", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261215140000_binder_completion_titles.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(name => name.endsWith(".sql") && name < migration)
      .sort()
  });
  t.after(() => db.close());
  const a = "aa600000-0000-4000-8000-000000000001";
  const b = "aa600000-0000-4000-8000-000000000002";
  for (const [id, pseudo] of [
    [a, "FullA"],
    [b, "FullB"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo })]
    );
  }
  await db.exec(`insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url,event_only) values
    ('test','1','First','SERIE','Sunny','C','',false),
    ('test','2','Last','SERIE','Sunny','R','',false),
    ('test','3','Bonus','SERIE','Sunny','SR','',true),
    ('test','4','Only bonus','SERIE','Empty','C','',true);
    select public.refresh_catalogue_links_cache();`);
  const give = (user, card) =>
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity) select $1,id,rarete_base from public.cards where source='test' and source_id=$2",
      [user, card]
    );
  await give(a, "1");
  await give(a, "2");
  await give(b, "1");
  await give(b, "1");
  await db.exec(readFileSync(new URL(migration, directory), "utf8"));
  const catalog = async () =>
    (await db.query("select public.get_binder_completion_titles() titles"))
      .rows[0].titles;
  const titles = await catalog();
  const id = Object.keys(titles).find(key => titles[key].name === "Sunny");
  assert.ok(id);
  assert.ok(!Object.values(titles).some(row => row.name === "Empty"));
  const unlocks = async user =>
    (
      await db.query(
        "select title_id,seen_at from public.player_title_unlocks where user_id=$1 and title_id=$2",
        [user, id]
      )
    ).rows;
  assert.ok((await unlocks(a))[0].seen_at);
  await give(b, "3");
  assert.deepEqual(await unlocks(b), []);
  await db.query(
    "update public.user_cards set user_id=$1 where card_id=(select id from public.cards where source='test' and source_id='2')",
    [b]
  );
  assert.equal((await unlocks(a)).length, 1);
  assert.deepEqual(await unlocks(b), [{ title_id: id, seen_at: null }]);
  await give(b, "2");
  const notices = async user =>
    (
      await db.query(
        "select id from public.notifications where user_id=$1 and type='player_title_unlocked'",
        [user]
      )
    ).rows;
  assert.equal((await notices(a)).length, 0);
  assert.equal((await notices(b)).length, 1);
  await db.exec(
    "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values ('test','5','New','SERIE','Future','R','')"
  );
  await give(a, "5");
  assert.ok(Object.values(await catalog()).some(row => row.name === "Future"));
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  await db.exec("set role authenticated");
  assert.ok((await catalog())[id].active);
  const profile = (
    await db.query(
      "select public.update_profile_appearance_titled('',null,'{}',null,null,null,$1) p",
      [id]
    )
  ).rows[0].p;
  assert.equal(profile.titleId, id);
});

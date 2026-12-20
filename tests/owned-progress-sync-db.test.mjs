import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import {
  pgliteMigrationSource,
  replayMigrations
} from "../scripts/replay-migrations.mjs";

const directory = new URL("../supabase/migrations/", import.meta.url);
const migration = "20261220030000_sync_owned_progress.sql";
const a = "66000000-0000-4000-8000-000000000001";
const b = "66000000-0000-4000-8000-000000000002";

test("repair stock, unique and classified counts, then track catalogue edits and transfers", async t => {
  const { db } = await replayMigrations({
    migrations: readdirSync(directory)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  await db.exec(`
    insert into auth.users(id,raw_user_meta_data)
      values ('${a}','{"pseudo":"StockAlice"}'),('${b}','{"pseudo":"StockBob"}');
    insert into public.cards(id,source_id,nom,categorie,franchise,rarete_base,image_url,source)
      select md5(k)::uuid,k,k,'FILM','Sync',r::public.card_rarity,'image','test'
      from (values ('one','R'),('two','C'),('three','C'),('four','LR')) as cards(k,r);
    insert into public.user_cards(id,user_id,card_id,rarity,is_locked)
      values (md5('first')::uuid,'${a}',md5('one')::uuid,'R',true),
             (md5('second')::uuid,'${a}',md5('one')::uuid,'R',false),
             (md5('third')::uuid,'${a}',md5('two')::uuid,'C',false),
             (md5('fourth')::uuid,'${b}',md5('one')::uuid,'R',false);
    update public.cards set categorie='ANIME/MANGA',rarete_base='SR' where source_id='one';
    update public.user_seen_cards set owned_copies=3 where user_id='${a}' and card_id=md5('one')::uuid;
    delete from public.user_seen_cards where user_id='${a}' and card_id=md5('two')::uuid;
    insert into public.user_seen_cards values ('${a}',md5('three')::uuid,1);
    insert into public.user_progress_counters values ('${a}','owned_category:MANGA',2),
      ('${b}','owned_rarity:LR',73),('${a}','peak_category:MANGA',42);
    update public.user_progress_counters set value=98 where metric='owned_unique' and user_id='${a}';
  `);
  const holdings = async id =>
    (
      await db.query(
        `select jsonb_object_agg(metric,value) as counts
     from public.user_progress_counters where user_id=$1 and starts_with(metric,'owned_') and value>0`,
        [id]
      )
    ).rows[0].counts;
  const snapshot = async () =>
    (
      await db.query(`
    select
      (select jsonb_agg(to_jsonb(u) order by id) from public.user_cards u) as inventory,
      (select jsonb_agg(to_jsonb(p) order by user_id,metric) from public.user_progress_counters p
        where not starts_with(metric,'owned_')) as history,
      (select jsonb_agg(karas_balance order by user_id) from public.user_profiles) as balances
  `)
    ).rows[0];
  const before = await snapshot();
  const sql = pgliteMigrationSource(
    readFileSync(new URL(migration, directory), "utf8")
  );
  await db.exec(sql);
  assert.deepEqual(await snapshot(), before);
  assert.deepEqual(
    (
      await db.query(
        `
    select c.source_id,s.owned_copies::int as n from public.user_seen_cards s
    join public.cards c on c.id=s.card_id where user_id=$1 order by c.source_id
  `,
        [a]
      )
    ).rows,
    [
      { source_id: "one", n: 2 },
      { source_id: "three", n: 0 },
      { source_id: "two", n: 1 }
    ]
  );
  const repaired = {
    owned_unique: 2,
    "owned_rarity:SR": 2,
    "owned_rarity:C": 1,
    "owned_category:FILM": 1,
    "owned_category:ANIME/MANGA": 1
  };
  assert.deepEqual(await holdings(a), repaired);
  assert.deepEqual(await holdings(b), {
    owned_unique: 1,
    "owned_rarity:SR": 1,
    "owned_category:ANIME/MANGA": 1
  });
  await db.exec(`
    update public.cards set categorie='SERIE',rarete_base='SSR' where source_id in ('one','two','three');
    update public.cards set nom='Other',rarete_base=rarete_base where source_id='two';
  `);
  assert.deepEqual(await holdings(a), {
    owned_unique: 2,
    "owned_rarity:SSR": 3,
    "owned_category:SERIE": 2
  });
  assert.deepEqual(await holdings(b), {
    owned_unique: 1,
    "owned_rarity:SSR": 1,
    "owned_category:SERIE": 1
  });
  assert.deepEqual(await snapshot(), before);
  await db.exec(
    "begin; update public.cards set rarete_base='LR' where source_id='one';"
  );
  assert.equal((await holdings(a))["owned_rarity:LR"], 2);
  await db.exec("rollback");
  assert.equal((await holdings(a))["owned_rarity:SSR"], 3);
  await db.exec(`
    update public.cards set rarete_base='R' where source_id='one';
    update public.cards set categorie='FILM' where source_id='two';
    update public.user_cards set user_id='${b}' where id=md5('second')::uuid;
    delete from public.user_cards where id=md5('third')::uuid;
  `);
  assert.deepEqual(await holdings(a), {
    owned_unique: 1,
    "owned_rarity:R": 1,
    "owned_category:SERIE": 1
  });
  assert.deepEqual(await holdings(b), {
    owned_unique: 1,
    "owned_rarity:R": 2,
    "owned_category:SERIE": 1
  });
  const discoveries = (await snapshot()).history.filter(
    x => x.metric === "new_cards"
  );
  await db.exec(`insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
     values ('${a}',md5('four')::uuid,'LR',true,true);`);
  assert.deepEqual(await holdings(a), {
    owned_unique: 2,
    "owned_rarity:R": 1,
    "owned_rarity:LR": 1,
    "owned_category:SERIE": 1,
    "owned_category:FILM": 1
  });
  assert.deepEqual(
    (await snapshot()).history.filter(x => x.metric === "new_cards"),
    discoveries
  );
});

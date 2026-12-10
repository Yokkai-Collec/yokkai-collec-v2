// Explicit local-only benchmark. Never connects to SSH or a remote Docker context.
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { bootstrapSQL } from "./replay-migrations.mjs";

const container = process.env.TEST_POSTGRES_CONTAINER;
if (!container || !/^supabase_db_/.test(container))
  throw new Error("Name a local Supabase test container");
const endpoint = execFileSync(
  "docker",
  ["context", "inspect", "--format", "{{.Endpoints.docker.Host}}"],
  { encoding: "utf8" }
).trim();
if (!/^(npipe:|unix:)/.test(endpoint)) throw new Error("Remote Docker refused");
const database = "binder_scale_220";
const player = "22000000-0000-4000-8000-000000000001";
function query(sql, db = database) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "docker",
      [
        "exec",
        "-i",
        container,
        "psql",
        "-X",
        "-w",
        "-qAt",
        "-U",
        "postgres",
        "-d",
        db,
        "-v",
        "ON_ERROR_STOP=1"
      ],
      { windowsHide: true }
    );
    let output = "",
      error = "";
    child.stdout.on("data", b => (output += b));
    child.stderr.on("data", b => (error += b));
    child.on("close", code =>
      code === 0
        ? resolve(output.trim())
        : reject(new Error(error.slice(-5000)))
    );
    child.stdin.on("error", () => {});
    child.stdin.end(sql + "\n");
  });
}
const results = { database, copies: 100000, measurements: {} };
async function measure(name, sql) {
  const start = performance.now();
  const value = await query(sql);
  results.measurements[name] = {
    ms: Math.round(performance.now() - start),
    value
  };
  console.log(name, JSON.stringify(results.measurements[name]));
  return value;
}
const setup = process.argv.includes("--setup");
if (setup) {
  // Refuse to overwrite any existing benchmark database.
  await query(`create database ${database} owner postgres;`, "postgres");
  const files = readdirSync("supabase/migrations")
    .filter(f => f.endsWith(".sql"))
    .sort();
  const source =
    bootstrapSQL +
    "\n" +
    files.map(f => readFileSync(`supabase/migrations/${f}`, "utf8")).join("\n");
  await measure("migrations", source);
  await measure(
    "seed",
    `
    insert into auth.users(id,raw_user_meta_data) values ('${player}','{"pseudo":"Scale220"}');
    insert into public.user_profiles(user_id,pseudo,karas_balance) values ('${player}','Scale220',100) on conflict(user_id) do update set karas_balance=100;
    insert into public.cards(id,source_id,nom,categorie,franchise,rarete_base,image_url,source)
    select ('22000001-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'scale-'||i,'Scale card '||i,'ANIME/MANGA','Scale benchmark','C','https://example.test/card.png','scale-test' from generate_series(1,1000) i;
    insert into public.user_cards(id,user_id,card_id,rarity)
    select ('22000002-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'${player}',
      ('22000001-0000-4000-8000-'||lpad((1+((i-1)%1000))::text,12,'0'))::uuid,'C' from generate_series(1,100000) i;
    analyze public.user_cards; analyze public.cards;`
  );
}
const auth = `set request.jwt.claim.sub='${player}'; set statement_timeout='120s';`;
await measure(
  "old_first_page",
  `${auth} select jsonb_array_length(public.get_collection_groups_page(p_limit=>60)->'groups');`
);
await measure(
  "compact_selection",
  `${auth} select length(public.get_collection_selection()::text);`
);
if (process.argv.includes("--atomic")) {
  await measure(
    "delete_100000_atomic",
    `${auth} begin;
    select public.discard_collection_selection(array(select id from public.user_cards where user_id='${player}' order by id));
    set constraints all immediate;
    select json_build_object('remaining',(select count(*) from public.user_cards where user_id='${player}'),
      'balance',(select karas_balance from public.user_profiles where user_id='${player}'),
      'ledger',(select count(*) from public.regular_pack_card_transfers where from_user_id='${player}' and transfer_type='removed'),
      'banner_checks',(select count(*) from public.deleted_banner_checks)); rollback;`
  );
}
if (process.argv.includes("--delete")) {
  await measure(
    "delete_2000",
    `${auth} begin; select public.discard_collection_cards(array(select id from public.user_cards where user_id='${player}' order by id limit 2000)); rollback;`
  );
  await measure(
    "lock_100000",
    `${auth} begin; select public.lock_collection_cards(array(select id from public.user_cards where user_id='${player}' order by id)); rollback;`
  );
}
if (process.argv.includes("--delete-all")) {
  await measure(
    "delete_100000_batched",
    `${auth} begin;
    do $$ declare ids uuid[]; begin
      loop select array_agg(id) into ids from (select id from public.user_cards where user_id='${player}' order by id limit 2000) batch;
        exit when ids is null;
        perform public.discard_collection_cards(ids);
      end loop;
    end $$;
    select json_build_object('remaining',(select count(*) from public.user_cards where user_id='${player}'),
      'balance',(select karas_balance from public.user_profiles where user_id='${player}')); rollback;`
  );
  await measure(
    "lock_100000_batched",
    `${auth} begin;
    do $$ declare ids uuid[]; begin
      for batch in 0..49 loop
        select array_agg(id) into ids from (select id from public.user_cards where user_id='${player}' order by id offset batch*2000 limit 2000) items;
        perform public.lock_collection_cards(ids);
      end loop;
    end $$;
    select count(*) from public.user_cards where user_id='${player}' and is_locked; rollback;`
  );
}
writeFileSync(
  process.env.BENCHMARK_OUTPUT || "benchmark-large-collection.local.json",
  JSON.stringify(results, null, 2)
);
console.log(
  "Local benchmark complete; database retained for browser and follow-up checks."
);

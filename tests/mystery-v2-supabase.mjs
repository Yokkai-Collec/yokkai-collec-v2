// Run explicitly with node tests/mystery-v2-supabase.mjs and local Docker.
// Uses a new project for each run. Never reads the app's Supabase credentials.
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createClient } from "@supabase/supabase-js";

const project = "yokkai-mystery-" + randomUUID().slice(0, 12);
const endpoint = "http://127.0.0.1:58421";
let key;
const psql = user => [
  "exec",
  "-i",
  "supabase_db_" + project,
  "psql",
  "-X",
  "-qAt",
  "-U",
  user,
  "-d",
  "postgres",
  "-v",
  "ON_ERROR_STOP=1"
];
function sql(input, user = "postgres") {
  return execFileSync("docker", psql(user), {
    input,
    encoding: "utf8",
    maxBuffer: 32e6
  }).trim();
}

// Hold the same auction row until both HTTP requests are visibly blocked in PG.
// Promise.all alone can easily pass without any overlap on a fast local server.
async function race(id, name, requests) {
  const gate = spawn("docker", psql("postgres"));
  let out = "",
    err = "";
  gate.stdout.on("data", b => (out += b));
  gate.stderr.on("data", b => (err += b));
  const closed = new Promise((resolve, reject) => {
    gate.on("error", reject);
    gate.on("close", code => (code === 0 ? resolve() : reject(new Error(err))));
  });
  const until = async check => {
    const limit = Date.now() + 5000;
    while (!check()) {
      assert.ok(Date.now() < limit, "No overlap for " + name + " " + err);
      await delay(50);
    }
  };
  try {
    gate.stdin
      .write(`begin; set local idle_in_transaction_session_timeout='15s';
      select id from public.auctions where id='${id}' for update;\n`);
    await until(() => out.includes(id));
    const results = Promise.all(requests.map(request => request()));
    await until(
      () =>
        sql(
          `select count(*) from pg_stat_activity where wait_event_type='Lock'
       and pid<>pg_backend_pid() and query like '%${name}%'`,
          "supabase_admin"
        ) === "2"
    );
    return results;
  } finally {
    gate.stdin.end("commit;\n");
    await closed;
  }
}

function client() {
  return createClient(endpoint, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
}
function ok({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}
async function account(prefix) {
  const db = client();
  const credentials = {
    email: randomUUID() + "@example.com",
    password: randomUUID()
  };
  const pseudo = prefix + randomUUID().slice(0, 7);
  const { user, session } = ok(
    await db.auth.signUp({ ...credentials, options: { data: { pseudo } } })
  );
  assert.ok(session);
  async function reconnect() {
    const next = client();
    const login = ok(await next.auth.signInWithPassword(credentials));
    assert.equal(login.user.id, user.id);
    return next;
  }
  return { db, id: user.id, reconnect };
}

async function verify() {
  const players = [await account("Bid"), await account("Bid")];
  const ids = players.map(p => "'" + p.id + "'").join(",");
  sql(`update public.event_runtime_config set enabled=true,mystery_v2_enabled=true;
    update public.user_profiles set karas_balance=10000 where user_id in (${ids});
    insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source,event_only)
    select 'mv-'||tier||i,'Prize '||tier||i,'Anime','Series',tier::public.card_rarity,
      'https://example.test/card.png','test',false from unnest(array['R','SR','SSR','LR']) tier cross join generate_series(1,2) i;`);
  const balance = player =>
    Number(
      sql(
        `select karas_balance from public.user_profiles where user_id='${player.id}'`
      )
    );
  const open = day => {
    const id =
      sql(`insert into public.auctions(is_mystery,mystery_day,starting_price,current_price,duration_minutes,ends_at)
      values(true,date '2098-01-01'+${day},50,50,900,now()+interval '2 hours') returning id`);
    sql(`select public.open_mystery_v2('${id}');`);
    return { p_auction_id: id };
  };
  const sale = open(1);
  const id = sale.p_auction_id;
  const bid = (db, amount, round = sale) =>
    db.rpc("place_bid", { ...round, p_amount: amount });
  const detail = async (db, round = sale) =>
    ok(await db.rpc("get_auction", round));
  const pending = async db => ok(await db.rpc("my_pending_mystery_choices"));
  const chat = async db => ok(await db.rpc("get_auction_chat", sale));
  const post = db =>
    db.rpc("send_auction_chat_message", {
      ...sale,
      p_message: "Mystery V2",
      p_gif_url: null
    });
  const history = async db =>
    ok(await db.rpc("list_mystery_auction_history_page", { p_before: null }))
      .items;
  const choose = (db, index, round = sale) =>
    db.rpc("choose_mystery_card", { ...round, p_choice: index });
  assert.ok((await bid(client(), 60)).error);
  assert.match(
    (await bid(players[0].db, 60)).error?.message ?? "",
    /DISCORD_COMMERCE_REQUIRED/
  );
  sql(
    `update public.discord_commerce_status set oauth_valid=true,oauth_validated_at=now() where user_id in (${ids});`
  );
  assert.equal((await detail(players[0].db)).mysteryV2.options, null);
  assert.match(
    (await post(players[0].db)).error?.message ?? "",
    /CHAT_PARTICIPANTS_ONLY/
  );
  console.log("Auth, commerce and chat gates OK");

  const bids = await race(
    id,
    "place_bid",
    players.map(p => () => bid(p.db, 60))
  );
  assert.equal(
    bids.filter(r => !r.error).length,
    1,
    JSON.stringify(bids.map(r => r.error?.message))
  );
  const loser = bids.findIndex(r => r.error);
  assert.match(bids[loser].error.message, /BID_TOO_LOW/);
  const winner = players[loser],
    other = players[1 - loser];
  assert.equal(balance(other), 9940);
  assert.equal(balance(winner), 10000);
  assert.equal((await detail(other.db)).mysteryV2.participants, 1);
  ok(await bid(winner.db, 70));
  assert.equal(balance(other), 10000);
  assert.equal(balance(winner), 9930);
  assert.equal((await chat(winner.db)).canPost, true);
  ok(await post(winner.db));
  assert.equal((await chat(other.db)).messages[0].message, "Mystery V2");
  console.log("Overlapping bids, escrow, refund and chat OK");

  // Only the two competing accounts log in. Seed the remaining distinct bidders.
  sql(`with people as (insert into auth.users(id,raw_user_meta_data)
    select gen_random_uuid(),jsonb_build_object('pseudo','Guest'||i) from generate_series(1,98) i returning id)
    insert into public.bids(auction_id,bidder_id,amount) select '${id}',id,50 from people;`);
  const close = round =>
    sql(`update public.auctions set ends_at=now()-interval '1 minute' where id='${round.p_auction_id}';
    select public.settle_expired_auctions();`);
  ok(await winner.db.auth.signOut());
  close(sale);
  const result = await detail(other.db);
  assert.equal(result.status, "sold");
  assert.equal(result.buyerId, winner.id);
  assert.equal(result.card, null);
  const { options, deadline, participants } = result.mysteryV2;
  assert.equal(participants, 100);
  assert.equal(options.length, 2);
  assert.notEqual(options[0].id, options[1].id);
  assert.ok(options.every(c => ["SSR", "LR"].includes(c.rarity)));
  assert.ok(Math.abs(Date.parse(deadline) - Date.now() - 48 * 3600000) < 60000);
  assert.equal((await chat(other.db)).canPost, false);
  assert.equal((await chat(other.db)).messages[0].message, "Mystery V2");
  assert.deepEqual(await pending(other.db), []);
  assert.deepEqual(await history(other.db), []);
  assert.match(
    (await choose(other.db, 0)).error?.message ?? "",
    /MYSTERY_CHOICE_UNAVAILABLE/
  );
  const tabA = await winner.reconnect(),
    tabB = await winner.reconnect();
  assert.deepEqual((await pending(tabA))[0].options, options);
  assert.equal((await pending(tabB))[0].deadline, deadline);
  console.log("Offline settlement, public reveal, 48h and reconnect OK");

  const copies = () =>
    Number(
      sql(`select count(*) from public.user_cards where user_id='${winner.id}'`)
    );
  assert.equal(copies(), 0);
  const [a, b] = (
    await race(id, "choose_mystery_card", [
      () => choose(tabA, 0),
      () => choose(tabB, 1)
    ])
  ).map(ok);
  assert.ok(a === 0 || a === 1);
  assert.equal(a, b);
  assert.deepEqual(await pending(tabA), []);
  assert.equal(copies(), 1);
  assert.equal(
    sql(
      `select count(*) from public.mystery_special_editions where auction_id='${id}'`
    ),
    "1"
  );
  const awards = await history(other.db);
  assert.equal(awards.length, 1);
  assert.equal(awards[0].special, true);
  assert.equal(awards[0].card.id, options[a].id);
  assert.equal((await detail(other.db)).card.id, options[a].id);
  assert.equal(balance(winner), 9930);
  console.log("Conflicting choices, single mint, edition and history OK");

  const second = open(2);
  ok(await bid(tabA, 60, second));
  sql(`insert into public.bids(auction_id,bidder_id,amount)
    select '${second.p_auction_id}',bidder_id,50 from public.bids where auction_id='${id}' and bidder_id not in (${ids}) limit 74;`);
  close(second);
  assert.equal((await pending(tabA))[0].id, second.p_auction_id);
  sql(`update public.mystery_v2_rounds set deadline=now()-interval '1 second',fallback=1 where auction_id='${second.p_auction_id}';
    select public.expire_mystery_choices();select public.expire_mystery_choices();`);
  assert.equal(ok(await choose(tabB, 0, second)), 1);
  const final = await detail(other.db, second);
  assert.equal(final.mysteryV2.automatic, true);
  assert.equal(final.mysteryV2.participants, 75);
  assert.deepEqual(await pending(tabA), []);
  assert.equal(copies(), 2);
  assert.equal((await history(other.db)).length, 2);
  assert.equal(balance(winner), 9870);
  console.log("Expired fallback, repeated worker and late selection OK");
}
const workdir = mkdtempSync(join(tmpdir(), "yokkai-mystery-"));
const cli = fileURLToPath(
  new URL("../node_modules/supabase/dist/supabase.js", import.meta.url)
);
function supabase(...args) {
  // The CLI prints local credentials on startup. Keep stdout private.
  return execFileSync(process.execPath, [cli, "--workdir", workdir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    maxBuffer: 8e6
  });
}
function migrate() {
  assert.match(sql("show server_version"), /^17\./);
  assert.equal(
    sql("select count(*) from pg_tables where schemaname='public'"),
    "0"
  );
  // Exercise the workers ourselves, without the scheduler racing the fixtures.
  sql(
    "alter system set cron.launch_active_jobs = off;select pg_reload_conf();",
    "supabase_admin"
  );
  sql(
    `create extension if not exists pg_cron;
    grant usage on schema cron to postgres;
    grant select on table cron.job to postgres;
    grant execute on function cron.schedule(text,text,text) to postgres;
    grant supabase_storage_admin to postgres;`,
    "supabase_admin"
  );
  assert.equal(sql("show cron.launch_active_jobs", "supabase_admin"), "off");
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const files = readdirSync(directory)
    .filter(n => n.endsWith(".sql"))
    .sort();
  sql(
    "set client_min_messages=warning;\n" +
      files.map(n => readFileSync(new URL(n, directory), "utf8")).join("\n") +
      "\nnotify pgrst,'reload schema';"
  );
  sql("revoke supabase_storage_admin from postgres;", "supabase_admin");
  console.log(
    files.length,
    "migrations applied on PostgreSQL",
    sql("show server_version")
  );
}
mkdirSync(join(workdir, "supabase"));
writeFileSync(
  join(workdir, "supabase", "config.toml"),
  `project_id="${project}"
[api]
port=58421
[db]
port=58422
shadow_port=58420
major_version=17
[db.seed]
enabled=false
[auth]
site_url="http://127.0.0.1:3457"
[auth.email]
enable_confirmations=false
`
);
try {
  supabase(
    "start",
    "-x",
    "studio,postgres-meta,edge-runtime,logflare,vector,realtime,imgproxy,mailpit,supavisor"
  );
  const status = JSON.parse(supabase("status", "-o", "json"));
  assert.equal(status.API_URL, endpoint);
  key = status.ANON_KEY;
  assert.ok(key);
  migrate();
  await verify();
} finally {
  supabase("stop", "--no-backup");
  rmSync(workdir, { recursive: true, force: true });
}

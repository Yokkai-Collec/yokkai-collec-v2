// Disposable PostgreSQL only; no host ports, SSH or production configuration.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { bootstrapSQL } from "../scripts/replay-migrations.mjs";

const container = process.env.TEST_POSTGRES_CONTAINER;
assert(
  container,
  "TEST_POSTGRES_CONTAINER must identify a disposable PostgreSQL container"
);
assert.equal(
  execFileSync(
    "docker",
    ["inspect", "--format", "{{.Config.Image}}", container],
    { encoding: "utf8" }
  ).trim(),
  "supabase/postgres:17.6.1.136"
);
const database = `market_requests_${Date.now()}`;
function session(sql, db = database) {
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
      "supabase_admin",
      "-d",
      db,
      "-v",
      "ON_ERROR_STOP=1"
    ],
    { stdio: "pipe", windowsHide: true }
  );
  let out = "",
    err = "";
  child.stdout.on("data", b => (out += b));
  child.stderr.on("data", b => (err += b));
  const done = new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", code =>
      code === 0 ? resolve(out.trim()) : reject(new Error(err.trim()))
    );
  });
  done.catch(() => {});
  child.stdin.write(sql + "\n");
  return { child, done, output: () => out };
}
async function query(sql, db) {
  const s = session(sql, db);
  s.child.stdin.end();
  return s.done;
}
async function until(check) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await delay(25);
  }
  throw new Error("Concurrency barrier timeout");
}
await query(
  `do $$begin
 if not exists(select 1 from pg_roles where rolname='postgres') then create role postgres login nosuperuser bypassrls createrole; end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;create database ${database} owner postgres;`,
  "postgres"
);
await query(`set role postgres;${bootstrapSQL}`);
const directory = new URL("../supabase/migrations/", import.meta.url);
const migrations = readdirSync(directory)
  .filter(n => n.endsWith(".sql"))
  .sort();
await query(
  `set role postgres;${migrations.map(name => readFileSync(new URL(name, directory), "utf8")).join("\n")}`
);
console.log(
  `${migrations.length} migrations replayed in disposable PostgreSQL 17 database`
);
const asPlayer = (user, sql) =>
  `set local role authenticated;set local request.jwt.claim.sub='${user}';${sql}`;
async function race(firstUser, firstSQL, secondUser, secondSQL, expectedError) {
  const tag = `request-race-${randomUUID()}`;
  const first = session(
    `set statement_timeout='15s';begin;${asPlayer(firstUser, firstSQL)};select 'READY';`
  );
  try {
    await Promise.race([
      until(() => first.output().includes("READY")),
      first.done.then(() => {
        throw new Error("First operation did not reach barrier");
      })
    ]);
    const second = session(
      `set application_name='${tag}';set statement_timeout='15s';begin;${asPlayer(secondUser, secondSQL)};commit;`
    );
    second.child.stdin.end();
    await until(
      async () =>
        (await query(
          `select exists(select 1 from pg_stat_activity where application_name='${tag}' and wait_event_type='Lock')`
        )) === "t"
    );
    first.child.stdin.end("commit;\n");
    await first.done;
    if (expectedError) await assert.rejects(second.done, expectedError);
    else await second.done;
  } finally {
    if (!first.child.stdin.writableEnded) first.child.stdin.end("rollback;\n");
  }
}
async function fixture() {
  const [buyer, secondBuyer, seller, secondSeller, card, copy, secondCopy] =
    Array.from({ length: 7 }, () => randomUUID());
  await query(`insert into auth.users(id,raw_user_meta_data) values ${[buyer, secondBuyer, seller, secondSeller].map(id => `('${id}','{"pseudo":"R${id.replaceAll("-", "").slice(0, 12)}"}')`).join(",")};
 update public.user_profiles set karas_balance=10000 where user_id in('${buyer}','${secondBuyer}');
 insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values('${card}','test','${card}','Request race','Anime','SSR','https://example.test/card.png');
 insert into public.user_cards(id,user_id,card_id,rarity) values('${copy}','${seller}','${card}','SSR'),('${secondCopy}','${secondSeller}','${card}','SSR');`);
  const create = async user =>
    query(
      `begin;${asPlayer(user, `select public.create_market_request('${card}',8000,'${randomUUID()}')`)};commit;`
    );
  const id = await create(buyer);
  const state = async () =>
    JSON.parse(
      await query(`select jsonb_build_object(
 'buyer',(select karas_balance from public.user_profiles where user_id='${buyer}'),
 'secondBuyer',(select karas_balance from public.user_profiles where user_id='${secondBuyer}'),
 'seller',(select karas_balance from public.user_profiles where user_id='${seller}'),
 'secondSeller',(select karas_balance from public.user_profiles where user_id='${secondSeller}'),
 'reserved',(select coalesce(sum(price),0) from public.market_requests where card_id='${card}' and status='open'),
 'sales',(select count(*) from public.auctions a join public.market_requests r on r.id=a.buy_request_id where r.card_id='${card}'),
 'transfers',(select count(*) from public.regular_pack_card_transfers where card_instance_id in('${copy}','${secondCopy}')),
 'notifications',(select count(*) from public.notifications n join public.auctions a on a.id=n.reference_id join public.market_requests r on r.id=a.buy_request_id where r.card_id='${card}' and n.type in('auction_won','auction_sold')),
 'owner',(select user_id from public.user_cards where id='${copy}'),
 'status',(select status from public.market_requests where id='${id}'))`)
    );
  return {
    buyer,
    secondBuyer,
    seller,
    secondSeller,
    card,
    copy,
    secondCopy,
    id,
    create,
    state
  };
}
const fill = (id, copy) =>
  `select public.fill_market_request('${id}','${copy}')`;
const cancel = id => `select public.cancel_market_request('${id}')`;
function conserved(s) {
  assert.equal(
    s.buyer + s.secondBuyer + s.seller + s.secondSeller + s.reserved,
    20000
  );
  assert.equal(s.transfers, s.sales);
  assert.equal(s.notifications, s.sales * 2);
}
for (let iteration = 0; iteration < 4; iteration++) {
  const f = await fixture();
  await race(
    f.seller,
    fill(f.id, f.copy),
    f.secondSeller,
    fill(f.id, f.secondCopy),
    /REQUEST_CLOSED/
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.seller, 8000);
  assert.equal(s.secondSeller, 0);
  assert.equal(s.buyer, 2000);
  assert.equal(s.sales, 1);
  assert.equal(s.owner, f.buyer);
}
console.log(
  "PASS: two concurrent sellers, four races, one payment and one exact transfer each"
);
{
  const f = await fixture(),
    other = await f.create(f.secondBuyer);
  await race(
    f.seller,
    fill(f.id, f.copy),
    f.seller,
    fill(other, f.copy),
    /CARD_NOT_OWNED/
  );
  let s = await f.state();
  conserved(s);
  assert.equal(s.sales, 1);
  assert.equal(s.reserved, 8000);
  assert.equal(s.secondBuyer, 2000);
  await query(`begin;${asPlayer(f.secondBuyer, cancel(other))};commit;`);
  s = await f.state();
  conserved(s);
  assert.equal(s.secondBuyer, 10000);
}
console.log(
  "PASS: same copy on two requests, one payment, losing request remains refundable"
);
for (const saleFirst of [true, false]) {
  const f = await fixture();
  await race(
    saleFirst ? f.seller : f.buyer,
    saleFirst ? fill(f.id, f.copy) : cancel(f.id),
    saleFirst ? f.buyer : f.seller,
    saleFirst ? cancel(f.id) : fill(f.id, f.copy),
    saleFirst ? null : /REQUEST_CLOSED/
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.buyer, saleFirst ? 2000 : 10000);
  assert.equal(s.seller, saleFirst ? 8000 : 0);
  assert.equal(s.sales, saleFirst ? 1 : 0);
}
console.log("PASS: cancellation versus sale in both lock orders");
{
  const f = await fixture();
  await query(
    `update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id='${f.id}'`
  );
  await race(
    f.seller,
    fill(f.id, f.copy),
    f.secondSeller,
    fill(f.id, f.secondCopy),
    /REQUEST_CLOSED/
  );
  await query(
    "select public.expire_market_requests();select public.expire_market_requests()"
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.status, "expired");
  assert.equal(s.buyer, 10000);
  assert.equal(s.sales, 0);
}
console.log(
  "PASS: expired requests reject concurrent sales before cron, one full refund"
);
for (const auctionFirst of [true, false]) {
  const f = await fixture(),
    auction = `select public.create_auction('${f.copy}')`;
  await race(
    f.seller,
    auctionFirst ? auction : fill(f.id, f.copy),
    f.seller,
    auctionFirst ? fill(f.id, f.copy) : auction,
    auctionFirst ? /REQUEST_COPY_UNAVAILABLE/ : /CARD_NOT_OWNED/
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.sales, auctionFirst ? 0 : 1);
}
console.log(
  "PASS: same copy versus existing auction creation in both lock orders"
);
for (const tradeFirst of [true, false]) {
  const f = await fixture();
  await query(
    `insert into public.friendships(user_id,friend_id,status) values('${f.seller}','${f.secondBuyer}','accepted')`
  );
  const trade = `select public.create_trade_offer('${f.secondBuyer}',array['${f.copy}'::uuid])`;
  await race(
    f.seller,
    tradeFirst ? trade : fill(f.id, f.copy),
    f.seller,
    tradeFirst ? fill(f.id, f.copy) : trade,
    tradeFirst ? /REQUEST_COPY_UNAVAILABLE/ : /TRADE_CARD_UNAVAILABLE/
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.sales, tradeFirst ? 0 : 1);
}
console.log(
  "PASS: same copy versus existing trade admission in both lock orders"
);
{
  const f = await fixture(),
    key = randomUUID();
  await query(`begin;${asPlayer(f.buyer, cancel(f.id))};commit;`);
  const create = `select public.create_market_request('${f.card}',8000,'${key}')`;
  await race(f.buyer, create, f.buyer, create, null);
  const s = await f.state();
  conserved(s);
  assert.equal(s.buyer, 2000);
  assert.equal(s.reserved, 8000);
  assert.equal(
    await query(
      `select count(*) from public.market_requests where card_id='${f.card}' and status='open'`
    ),
    "1"
  );
}
console.log("PASS: concurrent create retry reserves exactly once");
{
  const f = await fixture();
  await query(
    `update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id='${f.id}'`
  );
  const first = session(
    "set role postgres;begin;select public.expire_market_requests();select 'READY';"
  );
  await until(() => first.output().includes("READY"));
  assert.equal(
    await query("set role postgres;select public.expire_market_requests()"),
    "0"
  );
  first.child.stdin.end("commit;\n");
  await first.done;
  await query("set role postgres;select public.expire_market_requests()");
  const s = await f.state();
  conserved(s);
  assert.equal(s.buyer, 10000);
  assert.equal(s.status, "expired");
}
console.log("PASS: overlapping expiration jobs refund each request once");
{
  const f = await fixture(),
    tag = `request-expiry-wait-${randomUUID()}`;
  const first = session(
    `set role postgres;begin;select id from public.market_requests where id='${f.id}' for update;select 'READY';`
  );
  await until(() => first.output().includes("READY"));
  const second = session(
    `set application_name='${tag}';begin;${asPlayer(f.seller, fill(f.id, f.copy))};commit;`
  );
  second.child.stdin.end();
  await until(
    async () =>
      (await query(
        `select exists(select 1 from pg_stat_activity where application_name='${tag}' and wait_event_type='Lock')`
      )) === "t"
  );
  first.child.stdin.write(
    `update public.market_requests set expires_at=clock_timestamp()+interval '200 milliseconds' where id='${f.id}';select 'DEADLINE';\n`
  );
  await until(() => first.output().includes("DEADLINE"));
  await delay(300);
  first.child.stdin.end("commit;\n");
  await first.done;
  await second.done;
  const s = await f.state();
  conserved(s);
  assert.equal(s.buyer, 10000);
  assert.equal(s.status, "expired");
  assert.equal(s.sales, 0);
}
console.log(
  "PASS: a sale that waits across the deadline rechecks the server clock"
);
console.log(
  "All PostgreSQL 17 request races passed; balances, escrow, receipts and notifications checked after every race."
);

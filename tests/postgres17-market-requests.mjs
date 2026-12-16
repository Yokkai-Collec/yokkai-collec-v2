// Disposable PostgreSQL only; no host ports, SSH or production configuration.
import assert from "node:assert/strict";
import { expectedPostgresImage } from "./postgres17-image.mjs";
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
  expectedPostgresImage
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
async function fixture(sameSeller = false) {
  const [buyer, secondBuyer, seller, secondSeller, card, copy, secondCopy] =
    Array.from({ length: 7 }, () => randomUUID());
  await query(`insert into auth.users(id,raw_user_meta_data) values ${[buyer, secondBuyer, seller, secondSeller].map(id => `('${id}','{"pseudo":"R${id.replaceAll("-", "").slice(0, 12)}"}')`).join(",")};
 update public.user_profiles set karas_balance=10000 where user_id in('${buyer}','${secondBuyer}');
 insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values('${card}','test','${card}','Request race','Anime','SSR','https://example.test/card.png');
 insert into public.user_cards(id,user_id,card_id,rarity) values('${copy}','${seller}','${card}','SSR'),('${secondCopy}','${sameSeller ? seller : secondSeller}','${card}','SSR');`);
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
 'fees',(select coalesce(sum(request_seller_fee),0) from public.auctions a join public.market_requests r on r.id=a.buy_request_id where r.card_id='${card}'),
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
    s.buyer + s.secondBuyer + s.seller + s.secondSeller + s.reserved + s.fees,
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
  assert.equal(s.seller, 7600);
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
  assert.equal(s.seller, saleFirst ? 7600 : 0);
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
{
  const f = await fixture();
  const cards = [randomUUID(), randomUUID()];
  await query(
    `insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values ${cards.map(id => `('${id}','test','${id}','Batch race','Anime','SSR','https://example.test/card.png')`).join(",")}`
  );
  await query(
    `insert into public.user_cards(user_id,card_id,rarity) select '${f.seller}',id,rarete_base from public.cards where id in ('${cards.join("','")}')`
  );
  const drafts = cards.map((id, index) => ({
    card_id: id,
    price: (index + 1) * 500,
    client_key: randomUUID()
  }));
  const batch = `select public.create_market_requests('${JSON.stringify(drafts)}'::jsonb)`;
  await race(f.buyer, batch, f.buyer, batch);
  const state = JSON.parse(
    await query(`select jsonb_build_object(
    'balance',(select karas_balance from public.user_profiles where user_id='${f.buyer}'),
    'reserved',(select sum(price) from public.market_requests where buyer_id='${f.buyer}' and status='open'),
    'requests',(select count(*) from public.market_requests where buyer_id='${f.buyer}'),
    'sales',(select count(*) from public.auctions where buyer_id='${f.buyer}'),
    'notifications',(select count(*) from public.notifications where user_id='${f.buyer}'))`)
  );
  assert.deepEqual(state, {
    balance: 500,
    reserved: 9500,
    requests: 3,
    sales: 0,
    notifications: 0
  });
  assert.equal(state.balance + state.reserved, 10000);
}
console.log("PASS: simultaneous bulk retries reserve every item exactly once");
{
  const f = await fixture(),
    second = randomUUID();
  await query(
    `insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values('${second}','test','${second}','Batch expiry','Anime','SSR','https://example.test/card.png');insert into public.user_cards(user_id,card_id,rarity) values('${f.seller}','${second}','SSR');update public.market_requests set expires_at=clock_timestamp()-interval '1 second' where id='${f.id}'`
  );
  const drafts = [
    { card_id: f.card, price: 8000, client_key: randomUUID() },
    { card_id: second, price: 500, client_key: randomUUID() }
  ];
  await race(
    f.buyer,
    `select public.create_market_requests('${JSON.stringify(drafts)}'::jsonb)`,
    f.seller,
    fill(f.id, f.copy),
    /REQUEST_CLOSED/
  );
  const state = JSON.parse(
    await query(`select jsonb_build_object(
    'balance',(select karas_balance from public.user_profiles where user_id='${f.buyer}'),
    'reserved',(select sum(price) from public.market_requests where buyer_id='${f.buyer}' and status='open'),
    'seller',(select karas_balance from public.user_profiles where user_id='${f.seller}'),
    'oldStatus',(select status from public.market_requests where id='${f.id}'),
    'sales',(select count(*) from public.auctions where buyer_id='${f.buyer}'),
    'owner',(select user_id from public.user_cards where id='${f.copy}'))`)
  );
  assert.deepEqual(state, {
    balance: 1500,
    reserved: 8500,
    seller: 0,
    oldStatus: "expired",
    sales: 0,
    owner: f.seller
  });
  assert.equal(state.balance + state.reserved, 10000);
}
console.log(
  "PASS: bulk replacement locks existing orders before wallet changes; concurrent expired sale stays closed"
);
const lockCopy = id => `select public.set_collection_card_locked('${id}',true)`;
{
  const f = await fixture();
  await race(
    f.seller,
    lockCopy(f.copy),
    f.secondSeller,
    lockCopy(f.secondCopy)
  );
  const state = await f.state();
  conserved(state);
  assert.equal(state.status, "cancelled");
  assert.equal(state.buyer, 10000);
  assert.equal(
    await query(
      `select count(*) from public.notifications where user_id='${f.buyer}' and type='market_request_locked' and reference_id='${f.id}'`
    ),
    "1"
  );
}
console.log(
  "PASS: locking both remaining copies concurrently refunds and notifies once"
);
for (const lockFirst of [true, false]) {
  const f = await fixture();
  await query(`begin;${asPlayer(f.seller, lockCopy(f.copy))};commit;`);
  const publish = `select public.create_market_request('${f.card}',500,'${randomUUID()}')`;
  if (lockFirst)
    await race(
      f.secondSeller,
      lockCopy(f.secondCopy),
      f.secondBuyer,
      publish,
      /REQUEST_NO_UNLOCKED_COPY/
    );
  else
    await race(f.secondBuyer, publish, f.secondSeller, lockCopy(f.secondCopy));
  const state = await f.state();
  conserved(state);
  assert.equal(state.reserved, 0);
  assert.equal(state.secondBuyer, 10000);
  assert.equal(state.buyer, 10000);
}
console.log("PASS: last lock versus new order in both lock orders");
{
  const f = await fixture(),
    card = randomUUID(),
    copy = randomUUID();
  await query(`insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values('${card}','test','${card}','Grouping','Anime','SSR','https://example.test/card.png');
    insert into public.user_cards(id,user_id,card_id,rarity) values('${copy}','${f.secondSeller}','${card}','SSR');
    begin;${asPlayer(f.buyer, `select public.create_market_request('${card}',1000,'${randomUUID()}')`)};commit;
    begin;${asPlayer(f.secondSeller, lockCopy(f.secondCopy))};commit;`);
  await race(f.seller, lockCopy(f.copy), f.secondSeller, lockCopy(copy));
  const state = await f.state();
  conserved(state);
  assert.equal(state.buyer, 10000);
  assert.equal(
    await query(
      `select count(*) from public.notifications where user_id='${f.buyer}' and type='market_request_locked'`
    ),
    "1"
  );
  assert.equal(
    await query(
      `select public.market_request_notification_details(n)->>'karaAmount' from public.notifications n where user_id='${f.buyer}' and type='market_request_locked'`
    ),
    "9000"
  );
}
console.log(
  "PASS: concurrent refunds from two sellers share the buyer's single alert"
);
{
  const f = await fixture();
  const publish = async () => {
    const card = randomUUID();
    await query(`insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url) values('${card}','test','${card}','Alert','Anime','SSR','https://example.test/card.png');
      insert into public.user_cards(user_id,card_id,rarity) values('${f.seller}','${card}','SSR');`);
    return `select public.create_market_request('${card}',1000,'${randomUUID()}')`;
  };
  await query(
    `set role postgres;do $flush$ begin while public.process_market_request_alerts()>0 loop null; end loop; end $flush$;update public.notifications set created_at=now()-interval '2 hours' where user_id='${f.seller}'`
  );
  // Publishing no longer locks the shared seller. The second buyer must
  // be able to commit while the first transaction is still open.
  const first = session(
    `begin;${asPlayer(f.buyer, await publish())};select 'READY';`
  );
  try {
    await until(() => first.output().includes("READY"));
    await query(
      `begin;set local lock_timeout='3s';${asPlayer(f.secondBuyer, await publish())};commit;`
    );
    first.child.stdin.end("commit;\n");
    await first.done;
  } finally {
    if (!first.child.stdin.writableEnded) first.child.stdin.end("rollback;\n");
  }
  await query(
    "set role postgres;select public.process_market_request_alerts()"
  );
  assert.equal(
    await query(`select public.market_request_notification_details(n)->>'requestCount' from public.notifications n
    where n.user_id='${f.seller}' and type='market_request_open' and n.created_at>now()-interval '1 hour'`),
    "2"
  );
  const state = await f.state();
  assert.equal(state.buyer, 1000);
  assert.equal(state.secondBuyer, 9000);
  conserved({
    ...state,
    reserved: Number(
      await query(
        `select sum(price) from public.market_requests where buyer_id in ('${f.buyer}','${f.secondBuyer}') and status='open'`
      )
    )
  });
}
console.log("PASS: concurrent buyers share a single seller alert");
{
  const f = await fixture();
  const edit = `select public.manage_market_requests('edit','[{"id":"${f.id}","price":8000,"next_price":7000}]')`;
  const sell = `select public.sell_request_copies('[{"id":"${f.id}","copy_id":"${f.copy}","price":8000}]',true)`;
  await race(f.buyer, edit, f.seller, sell, /REQUEST_PRICE_CHANGED/);
  const s = await f.state();
  conserved(s);
  assert.equal(s.reserved, 7000);
  assert.equal(s.buyer, 3000);
  assert.equal(s.sales, 0);
}
{
  const f = await fixture(true);
  const other = await f.create(f.secondBuyer);
  const quote = (id, copy) =>
    `select public.sell_request_copies('[{"id":"${id}","copy_id":"${copy}","price":8000}]',false)`;
  await race(
    f.seller,
    quote(f.id, f.copy),
    f.seller,
    quote(other, f.secondCopy),
    /REQUEST_LAST_COPY/
  );
  const s = await f.state();
  conserved(s);
  assert.equal(s.sales, 1);
  assert.equal(s.seller, 7600);
  assert.equal(s.reserved, 8000);
}
console.log(
  "PASS: changing quotes and concurrent duplicate sales keep the agreed price and last copy safe"
);
{
  const f = await fixture();
  const a = randomUUID(),
    b = randomUUID();
  await query(`with seeded as (
    insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url)
    select 'test','quota-'||i,'Quota '||i,'Anime','SSR','https://example.test/card.png'
    from generate_series(1,248) i returning id
  ) insert into public.market_requests(buyer_id,card_id,rarity,price,client_key,expires_at)
    select '${f.buyer}',id,'SSR',10,gen_random_uuid(),now()+interval '3 days' from seeded;
    insert into public.cards(id,source,source_id,nom,categorie,rarete_base,image_url)
    select id,'test',id::text,'Final slot','Anime','SSR','https://example.test/card.png' from unnest(array['${a}'::uuid,'${b}'::uuid]) id;
    insert into public.user_cards(user_id,card_id,rarity) values ('${f.seller}','${a}','SSR'),('${f.seller}','${b}','SSR');`);
  const order = id =>
    `select public.create_market_request('${id}',10,'${randomUUID()}')`;
  await race(f.buyer, order(a), f.buyer, order(b), /REQUEST_ACTIVE_LIMIT/);
  assert.equal(
    await query(
      `select count(*) from public.market_requests where buyer_id='${f.buyer}' and status='open'`
    ),
    "250"
  );
  assert.equal((await f.state()).buyer, 1990);
  console.log(
    "PASS: concurrent creations at 249 active requests allow one debit and one new order"
  );
}
{
  const f = await fixture();
  const second = await f.create(f.secondBuyer);
  await query(
    `update public.market_requests set expires_at=now()-interval '1 second' where id in ('${f.id}','${second}')`
  );
  const busy = session(
    `begin;select 1 from public.user_profiles where user_id='${f.buyer}' for update;select 'READY';`
  );
  try {
    await until(() => busy.output().includes("READY"));
    assert.equal(
      await query(
        "set statement_timeout='3s';set role postgres;select public.expire_market_requests()"
      ),
      "1"
    );
    const partial = await f.state();
    conserved(partial);
    assert.equal(partial.buyer, 2000);
    assert.equal(partial.secondBuyer, 10000);
    assert.equal(partial.status, "open");
  } finally {
    busy.child.stdin.end("commit;\n");
    await busy.done;
  }
  assert.equal(
    await query("set role postgres;select public.expire_market_requests()"),
    "1"
  );
  const done = await f.state();
  conserved(done);
  assert.equal(done.buyer, 10000);
  assert.equal(done.status, "expired");
}
console.log(
  "PASS: busy wallets do not delay other buyers and are refunded on the next pass"
);
{
  // Exercise the real batch bound without leaving load fixtures behind.
  const result = await query(`begin;
    create temporary table refund_buyers as select i,gen_random_uuid() id from generate_series(1,40) i;
    insert into auth.users(id,raw_user_meta_data)
      select id,jsonb_build_object('pseudo','RefundPeak'||i) from refund_buyers;
    update public.user_profiles set karas_balance=10000 where user_id in (select id from refund_buyers);
    with cards as (
      insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url)
      select 'test','expiry-'||i,'Peak '||i,'Anime','SSR','https://example.test/card.png' from generate_series(1,250) i returning id
    )
    insert into public.market_requests(buyer_id,card_id,rarity,price,client_key,expires_at)
      select b.id,c.id,'SSR',100+b.i,gen_random_uuid(),now()+interval '1 hour' from refund_buyers b cross join cards c;
    -- Keep future-dated statistics, as happens just before a spike in expirations.
    analyze public.market_requests;
    update public.market_requests set expires_at=now()-interval '1 second' where buyer_id in (select id from refund_buyers);
    set local role postgres;
    set local statement_timeout='10s';
    select public.expire_market_requests();
    select public.expire_market_requests();
    select public.expire_market_requests();
    reset role;
    select count(*) from public.user_profiles p join refund_buyers b on p.user_id=b.id where p.karas_balance=10000+250*(100+b.i);
    select count(*) from public.market_requests r join refund_buyers b on r.buyer_id=b.id where r.status='expired' and r.closed_at>=r.expires_at;
    rollback;`);
  assert.deepEqual(result.split(/\s+/).map(Number), [5000, 5000, 0, 40, 10000]);
}
console.log(
  "PASS: 10,000 simultaneous expirations refund 40 exact balances in two bounded passes"
);
console.log(
  "All PostgreSQL 17 request races passed; balances, escrow, receipts and notifications checked after every race."
);

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Discord ownership and commerce at activation", async t => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261219030000_discord_commerce.sql";
  const { db } = await replayMigrations({
    migrations: readdirSync(dir)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  await db.exec(`
    alter table auth.users add column created_at timestamptz default clock_timestamp();
    create table auth.identities(user_id uuid, provider text, provider_id text, unique(provider,provider_id));
  `);
  const query = async (sql, ...args) => (await db.query(sql, args)).rows[0]?.v;
  const addUser = async pseudo => {
    const id = randomUUID();
    await query(
      "insert into auth.users(id,raw_user_meta_data,email_confirmed_at) values ($1,$2,now())",
      id,
      JSON.stringify({ pseudo, provider_id: "123456789012345678" })
    );
    return id;
  };
  const login = (id, discord) =>
    query("insert into auth.identities values ($1,'discord',$2)", id, discord);
  const claim = (id, discord) =>
    query("select public.claim_discord_reward($1,$2) v", id, discord);
  const asUser = id =>
    query("select set_config('request.jwt.claim.sub',$1,false)", id);
  const old = await addUser("LegacyOwner");
  const receipt = await addUser("LegacyReward");
  const shared = "123456789012345678";
  await login(old, shared);
  assert.equal(await claim(receipt, shared), "claimed");
  const packs = () =>
    query(
      "select bonus_regular_packs v from public.user_profiles where user_id=$1",
      receipt
    );
  const before = await packs();
  await db.exec(readFileSync(new URL(migration, dir), "utf8"));
  assert.equal(await packs(), before);
  assert.equal(await claim(receipt, shared), "already-claimed");
  assert.equal(
    await query("select public.christmas_has_verified_discord($1) v", receipt),
    false
  );
  assert.equal(
    await query(
      "select user_id v from auth.identities where provider_id=$1",
      shared
    ),
    old
  );
  const buyer = await addUser("NewBuyer");
  const seller = await addUser("NewSeller");
  const oauth = await addUser("NewLogin");
  const discord = "223456789012345678";
  await login(oauth, discord);
  assert.equal(await claim(buyer, discord), "discord-used");
  assert.equal(await claim(oauth, discord), "claimed");
  const snowflake = ms => ((BigInt(ms) - 1420070400000n) << 22n).toString();
  const boundary = snowflake(Date.parse("2024-08-31T12:00:00Z"));
  const age = date =>
    query("select public.discord_old_enough($1,$2) v", boundary, date);
  assert.equal(await age("2025-02-28T12:00:00Z"), false);
  assert.equal(await age("2025-02-28T12:00:00.001Z"), true);

  const trade = (a, b) =>
    query(
      "insert into public.trade_offers(from_user,to_user,offered_karas) values ($1,$2,10) returning id v",
      a,
      b
    );
  for (const [a, b] of [
    [old, receipt],
    [old, seller],
    [seller, oauth]
  ])
    await query(
      "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
      a,
      b
    );
  await asUser(old);
  await trade(old, receipt);
  await assert.rejects(trade(old, seller), /DISCORD_COMMERCE_PARTNER/);
  await asUser(seller);
  await assert.rejects(trade(seller, old), /DISCORD_COMMERCE_REQUIRED/);
  const card = await query(
    "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) values('test','dc','DiscordExample','ANIME/MANGA','SSR','https://example.test/card.png') returning id v"
  );
  const copy = await query(
    "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR') returning id v",
    seller,
    card
  );
  const sale = () => query("select public.create_auction($1,10,60) v", copy);
  await assert.rejects(sale(), /DISCORD_COMMERCE_REQUIRED/);
  await asUser(buyer);
  await query(
    "update public.user_profiles set karas_balance=5000 where user_id=$1",
    buyer
  );
  const request = await query(
    "select public.create_market_request($1,100,$2,false) v",
    card,
    randomUUID()
  );
  await asUser(seller);
  const fill = () =>
    query("select public.fill_market_request($1,$2) v", request, copy);
  await assert.rejects(fill(), /DISCORD_COMMERCE_REQUIRED/);
  assert.equal(
    await query("select user_id v from public.user_cards where id=$1", copy),
    seller
  );
  const young = snowflake(Date.now() - 86400000);
  await login(seller, young);
  await assert.rejects(sale(), /DISCORD_COMMERCE_REQUIRED/);
  const validate = (user, id) =>
    query("select public.validate_discord_commerce($1,$2) v", user, id);
  assert.equal(await validate(seller, young), "too-young");
  assert.equal(await validate(seller, shared), "used");
  assert.equal(await claim(seller, young), "claimed");
  await assert.rejects(sale(), /DISCORD_COMMERCE_REQUIRED/);
  await db.exec("set role authenticated");
  await assert.rejects(
    db.exec("update public.discord_commerce_status set oauth_valid=true"),
    /permission denied/
  );
  await assert.rejects(validate(seller, shared), /permission denied/);
  assert.equal(
    await query(
      "select count(*)::int v from public.discord_commerce_status where not validated"
    ),
    1
  );
  await db.exec("reset role");
  const mature = "323456789012345678";
  assert.equal(await validate(seller, mature), "verified");
  assert.equal(await validate(buyer, mature), "used");
  assert.equal(await claim(buyer, mature), "discord-used");
  await assert.rejects(login(buyer, mature), /DISCORD_ALREADY_LINKED/);
  const offer = await trade(seller, oauth);
  await db.query("delete from auth.identities where user_id=$1", [oauth]);
  await asUser(oauth);
  await assert.rejects(
    query(
      "update public.trade_offers set status='accepted' where id=$1",
      offer
    ),
    /DISCORD_COMMERCE_REQUIRED/
  );
  await query(
    "update public.trade_offers set status='declined' where id=$1",
    offer
  );
  await asUser(seller);
  assert.equal((await fill()).status, "filled");
});

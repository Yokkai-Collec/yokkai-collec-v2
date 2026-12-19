import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Discord ownership and commerce at activation", async t => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261219030000_discord_commerce.sql";
  const { db } = await replayMigrations({
    withAuthIdentities: true,
    migrations: readdirSync(dir)
      .filter(n => n.endsWith(".sql") && n < migration)
      .sort()
  });
  t.after(() => db.close());
  await db.exec(`
    alter table auth.users add column email text, add column banned_until timestamptz, add column created_at timestamptz default clock_timestamp();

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
    query(
      "insert into auth.identities(user_id,provider,provider_id) values ($1,'discord',$2)",
      id,
      discord
    );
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
  const mismatch = await addUser("MixedAccount");
  await login(mismatch, "334567890123456789");
  assert.equal(await claim(mismatch, "344567890123456789"), "claimed");
  const before = await packs();
  await db.exec(readFileSync(new URL(migration, dir), "utf8"));
  assert.equal(await packs(), before);
  assert.equal(await claim(receipt, shared), "already-claimed");
  assert.equal(
    await query("select public.christmas_has_verified_discord($1) v", receipt),
    true
  );
  for (const id of [receipt, mismatch]) {
    assert.equal(
      await query(
        "select unlinked_at is not null v from public.discord_reward_claims where user_id=$1",
        id
      ),
      true
    );
    assert.equal(
      await query("select public.christmas_has_verified_discord($1) v", id),
      true
    );
  }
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
  await assert.rejects(
    query("select public.get_trade_context_compact($1)", seller),
    /DISCORD_COMMERCE_PARTNER/
  );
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
  const buy = () =>
    query(
      "select public.create_market_request($1,100,$2,false) v",
      card,
      randomUUID()
    );
  await assert.rejects(buy(), /DISCORD_COMMERCE_REQUIRED/);
  const buyerDiscord = "523456789012345678";
  await login(buyer, buyerDiscord);
  await assert.rejects(buy(), /REQUEST_NO_UNLOCKED_COPY/);
  assert.equal(
    await query(
      "select karas_balance v from public.user_profiles where user_id=$1",
      buyer
    ),
    5000
  );
  await asUser(seller);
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
  const duplicate = await addUser("DuplicateAccount");
  assert.equal(await validate(duplicate, mature), "used");
  assert.equal(await claim(duplicate, mature), "discord-used");
  await assert.rejects(login(duplicate, mature), /DISCORD_ALREADY_LINKED/);
  await asUser(buyer);
  const request = await buy();
  const unlink = id =>
    query("delete from auth.identities where user_id=$1", id);
  await assert.rejects(unlink(buyer), /DISCORD_COMMERCE_IN_PROGRESS/);
  await asUser(seller);
  const fill = () =>
    query("select public.fill_market_request($1,$2) v", request, copy);
  const offer = await trade(seller, oauth);
  await asUser(oauth);
  await db.exec("begin");
  await query(
    "update public.trade_offers set status='quarantined' where id=$1",
    offer
  );
  await assert.rejects(unlink(oauth), /DISCORD_COMMERCE_IN_PROGRESS/);
  await db.exec("rollback");
  await db.exec("begin");
  const ownCopy = await query(
    "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR') returning id v",
    oauth,
    card
  );
  await query("select public.create_auction($1,10,60) v", ownCopy);
  await assert.rejects(unlink(oauth), /DISCORD_COMMERCE_IN_PROGRESS/);
  await db.exec("rollback");
  await unlink(oauth);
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
  await unlink(buyer);
  await asUser(seller);
  const another = await query(
    "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR') returning id v",
    seller,
    card
  );
  const auction = await query(
    "select public.create_auction($1,10,60) v",
    another
  );
  await asUser(buyer);
  const bid = () => query("select public.place_bid($1,20) v", auction);
  await assert.rejects(bid(), /DISCORD_COMMERCE_REQUIRED/);
  assert.equal(
    await query(
      "select karas_balance v from public.user_profiles where user_id=$1",
      buyer
    ),
    4900
  );
  await login(buyer, buyerDiscord);
  await bid();
  await assert.rejects(unlink(buyer), /DISCORD_COMMERCE_IN_PROGRESS/);
  await assert.rejects(
    claim(buyer, "634567890123456789"),
    /DISCORD_LINK_MISMATCH/
  );
  await asUser(old);
  await query("insert into public.admin_users(user_id) values($1)", old);
  const status = id =>
    query("select public.admin_get_player($1)->'discordCommerce' v", id);
  assert.equal((await status(old)).method, "legacy");
  assert.equal((await status(oauth)).method, "pending");
  assert.equal((await status(buyer)).method, "login");
  assert.equal((await status(seller)).method, "verification");
  assert.ok((await status(seller)).validatedAt);
});

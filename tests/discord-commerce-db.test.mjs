import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Discord ownership and commerce at activation", async t => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const migration = "20261219060000_discord_commerce.sql";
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
  const priorLogin = await addUser("PriorLogin");
  const priorClaim = await addUser("PriorClaim");
  const reservedDiscord = "733456789012345678";
  await login(priorLogin, reservedDiscord);
  assert.equal(await claim(priorClaim, reservedDiscord), "claimed");
  const priorPacks = () =>
    query(
      "select bonus_regular_packs v from public.user_profiles where user_id=$1",
      priorClaim
    );
  const granted = await priorPacks();
  const mismatch = await addUser("MixedAccount");
  await login(mismatch, "334567890123456789");
  assert.equal(await claim(mismatch, "344567890123456789"), "claimed");
  const gift = await addUser("HistoricGift");
  const existing = await addUser("ExistingBuyer");
  const giftedDiscord = "443456789012345678";
  assert.equal(await claim(gift, giftedDiscord), "claimed");
  const snowflake = ms => ((BigInt(ms) - 1420070400000n) << 22n).toString();
  const recent = await addUser("RecentDiscord");
  await login(recent, snowflake(Date.now() - 86400000 * 2));
  await db.exec("update public.user_profiles set karas_balance=5000");
  const historicCard = await query(
    "insert into public.cards(source,source_id,nom,categorie,rarete_base,image_url) values('test','old-dc','BeforeActivation','ANIME/MANGA','SSR','https://example.test/old.png') returning id v"
  );
  const historicCopy = user =>
    query(
      "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR') returning id v",
      user,
      historicCard
    );
  const listed = await historicCopy(receipt);
  const available = await historicCopy(gift);
  await asUser(receipt);
  const listing = await query(
    "select public.create_auction($1,10,60) v",
    listed
  );
  await asUser(existing);
  await query("select public.place_bid($1,20) v", listing);
  const funded = await query(
    "select public.create_market_request($1,100,$2,false) v",
    historicCard,
    randomUUID()
  );
  await query(
    "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
    old,
    receipt
  );
  await asUser(old);
  const pendingOffer = await query(
    "insert into public.trade_offers(from_user,to_user,offered_karas) values ($1,$2,10) returning id v",
    old,
    receipt
  );
  const before = await packs();
  await db.exec(readFileSync(new URL(migration, dir), "utf8"));
  const verified = id =>
    query(
      "select validated v from public.discord_commerce_status where user_id=$1",
      id
    );
  for (const id of [old, mismatch, gift])
    assert.equal(await verified(id), true);
  for (const id of [receipt, existing, recent])
    assert.equal(await verified(id), false);
  await asUser(existing);
  await assert.rejects(
    query("select public.place_bid($1,30) v", listing),
    /DISCORD_COMMERCE_REQUIRED/
  );
  await assert.rejects(
    query("update public.market_requests set price=150 where id=$1", funded),
    /DISCORD_COMMERCE_REQUIRED/
  );
  await assert.rejects(
    query(
      "update public.market_requests set expires_at=expires_at+interval '1 day' where id=$1",
      funded
    ),
    /DISCORD_COMMERCE_REQUIRED/
  );
  const balance = () =>
    query(
      "select karas_balance v from public.user_profiles where user_id=$1",
      existing
    );
  const reserved = await balance();
  await db.exec("begin");
  await query("select public.cancel_market_request($1) v", funded);
  assert.equal(await balance(), reserved + 100);
  await db.exec("rollback");
  await asUser(receipt);
  await assert.rejects(
    query(
      "update public.trade_offers set status='accepted' where id=$1",
      pendingOffer
    ),
    /DISCORD_COMMERCE_REQUIRED/
  );
  await query(
    "update public.trade_offers set status='declined' where id=$1",
    pendingOffer
  );
  await asUser(old);
  await query("select public.place_bid($1,30) v", listing);
  assert.equal(
    await query("select buyer_id v from public.auctions where id=$1", listing),
    old
  );
  await asUser(gift);
  assert.equal(
    (
      await query(
        "select public.fill_market_request($1,$2) v",
        funded,
        available
      )
    ).status,
    "filled"
  );
  assert.equal(await verified(existing), false);
  const laterGift = await addUser("NewGift");
  assert.equal(await claim(laterGift, "543456789012345678"), "claimed");
  assert.equal(await verified(laterGift), false);
  await assert.rejects(
    login(laterGift, giftedDiscord),
    /DISCORD_ALREADY_LINKED/
  );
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
  const boundary = snowflake(Date.parse("2024-08-31T12:00:00Z"));
  const age = date =>
    query("select public.discord_old_enough($1,$2) v", boundary, date);
  assert.equal(await age("2025-02-28T12:00:00Z"), false);
  assert.equal(await age("2025-02-28T12:00:00.001Z"), true);

  // Keep the original activation checks above and apply the new rule separately.
  await db.exec(
    readFileSync(
      new URL("20261219210000_discord_three_months.sql", dir),
      "utf8"
    )
  );
  assert.equal(await age("2024-11-30T11:59:59.999Z"), false);
  assert.equal(await age("2024-11-30T12:00:00Z"), true);
  assert.equal(await age("2024-11-30T13:00:00+01:00"), true);
  assert.equal(
    await query("select public.discord_old_enough('bad-id',now()) v"),
    false
  );

  const trade = (a, b) =>
    query(
      "insert into public.trade_offers(from_user,to_user,offered_karas) values ($1,$2,10) returning id v",
      a,
      b
    );
  for (const [a, b] of [
    [old, gift],
    [old, seller],
    [seller, oauth]
  ])
    await query(
      "insert into public.friendships(user_id,friend_id,status) values($1,$2,'accepted')",
      a,
      b
    );
  await asUser(old);
  await trade(old, gift);
  await assert.rejects(trade(old, receipt), /DISCORD_COMMERCE_PARTNER/);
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
  await assert.rejects(
    login(seller, "633456789012345678"),
    /DISCORD_LINK_MISMATCH/
  );
  // A sign-in refresh of the original young identity must leave commerce intact.
  await query(
    "insert into auth.identities(user_id,provider,provider_id) values ($1,'discord',$2) on conflict(provider,provider_id) do update set updated_at=now()",
    seller,
    young
  );
  assert.equal(await verified(seller), true);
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
  assert.equal((await status(old)).method, "login");
  assert.equal((await status(receipt)).method, "pending");
  assert.equal((await status(gift)).method, "verification");
  assert.equal((await status(oauth)).method, "pending");
  assert.equal((await status(buyer)).method, "login");
  assert.equal((await status(seller)).method, "verification");
  assert.ok((await status(seller)).validatedAt);

  // The new threshold applies to both login and explicit verification.
  const fourMonths = snowflake(Date.now() - 120 * 86400000);
  const verifiedByLogin = await addUser("ThreeMonthLogin");
  const candidate = await addUser("ThreeMonthCandidate");
  await login(verifiedByLogin, fourMonths);
  assert.equal(await verified(verifiedByLogin), true);
  assert.equal(await validate(candidate, fourMonths), "used");
  await unlink(verifiedByLogin);
  assert.equal(await verified(verifiedByLogin), false);
  assert.equal(await validate(candidate, fourMonths), "verified");
  assert.equal(await validate(verifiedByLogin, fourMonths), "used");
  await assert.rejects(
    login(verifiedByLogin, fourMonths),
    /DISCORD_ALREADY_LINKED/
  );
  assert.equal(await claim(verifiedByLogin, fourMonths), "discord-used");

  // A restored prior receipt reserves a Discord without granting commerce or another reward.
  assert.equal(await verified(priorClaim), false);
  assert.equal(await validate(priorClaim, reservedDiscord), "used");
  await unlink(priorLogin);
  await query(
    "update public.discord_reward_claims set unlinked_at=null where user_id=$1",
    priorClaim
  );
  assert.equal(await verified(priorClaim), false);
  assert.equal(await validate(priorLogin, reservedDiscord), "used");
  await assert.rejects(
    login(priorLogin, reservedDiscord),
    /DISCORD_ALREADY_LINKED/
  );
  assert.equal(await validate(priorClaim, reservedDiscord), "verified");
  assert.equal(await claim(priorClaim, reservedDiscord), "already-claimed");
  assert.equal(await priorPacks(), granted);

  const early = await addUser("EarlyClaim");
  const earlyDiscord = snowflake(Date.now() - 70 * 86400000);
  assert.equal(await claim(early, earlyDiscord), "claimed");
  const deadline = seconds =>
    query(
      "update public.discord_reward_claims set commerce_age_exception_until=now()+make_interval(secs=>$2) where user_id=$1",
      early,
      seconds
    );
  await asUser(early);
  await db.exec("set role authenticated");
  await assert.rejects(deadline(60), /permission denied/);
  await db.exec("reset role");
  assert.equal(await validate(early, earlyDiscord), "too-young");
  await deadline(-1);
  assert.equal(await validate(early, earlyDiscord), "too-young");
  await deadline(60);
  assert.equal(await verified(early), false);
  assert.equal(await validate(early, young), "too-young");
  assert.equal(await validate(duplicate, earlyDiscord), "too-young");
  await assert.rejects(
    login(duplicate, earlyDiscord),
    /DISCORD_ALREADY_LINKED/
  );
  await query(
    "update public.discord_reward_claims set unlinked_at=now() where user_id=$1",
    early
  );
  assert.equal(await validate(early, earlyDiscord), "too-young");
  await login(duplicate, earlyDiscord);
  await assert.rejects(
    query(
      "update public.discord_reward_claims set unlinked_at=null where user_id=$1",
      early
    ),
    /DISCORD_ALREADY_LINKED/
  );
  await unlink(duplicate);
  await query(
    "update public.discord_reward_claims set unlinked_at=null where user_id=$1",
    early
  );
  assert.equal(await validate(early, earlyDiscord), "verified");
  assert.equal(await verified(early), true);
  assert.equal(
    await query(
      "select commerce_age_exception_until is null v from public.discord_reward_claims where user_id=$1",
      early
    ),
    true
  );
  assert.equal(await claim(early, earlyDiscord), "already-claimed");
  await assert.rejects(
    login(duplicate, earlyDiscord),
    /DISCORD_ALREADY_LINKED/
  );
});

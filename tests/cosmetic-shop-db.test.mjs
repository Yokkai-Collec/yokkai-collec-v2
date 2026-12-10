import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Pro cosmetic prices are computed by the server and old purchase retries stay idempotent", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const ordinary = randomUUID();
  const member = randomUUID();
  await db.query(
    `insert into auth.users(id,raw_user_meta_data)
     values($1,'{"pseudo":"RegularCosmetics"}'),($2,'{"pseudo":"ProCosmetics"}')`,
    [ordinary, member]
  );
  await db.query(
    "update public.user_profiles set karas_balance=7000 where user_id=any($1::uuid[])",
    [[ordinary, member]]
  );
  await db.query(
    `insert into public.pro_access_grants(user_id,reason,expires_at)
     values($1,'Cosmetic shop fixture',clock_timestamp()+interval '1 day')`,
    [member]
  );

  const asPlayer = async (player, sql, params = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      player
    ]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(sql, params)).rows[0].result;
    } finally {
      await db.exec("reset role");
    }
  };
  const shop = player =>
    asPlayer(player, "select public.get_card_cosmetic_shop() result");
  const buy = (player, id, price, quantity = 1, request = randomUUID()) =>
    asPlayer(player, "select public.buy_card_cosmetic($1,$2,$3,$4) result", [
      id,
      price,
      quantity,
      request
    ]);
  const find = (snapshot, id) => snapshot.items.find(item => item.id === id);
  const standard = await shop(ordinary);
  const pro = await shop(member);
  for (const [id, regularPrice, price] of [
    ["frame_halo_ssr", 250, 225],
    ["silver_screen", 1000, 900],
    ["violet_dusk", 1500, 1350],
    ["infinity_lightning", 2500, 2250],
    ["obsidian_seal", 650, 650]
  ]) {
    assert.equal(find(standard, id).price, regularPrice);
    assert.equal(find(standard, id).regularPrice, undefined);
    assert.equal(find(pro, id).price, price);
    assert.equal(
      find(pro, id).regularPrice,
      price < regularPrice ? regularPrice : undefined
    );
  }
  await assert.rejects(
    buy(ordinary, "silver_screen", 900),
    /COSMETIC_PRICE_CHANGED/
  );
  await assert.rejects(
    buy(member, "obsidian_seal", 585),
    /COSMETIC_PRICE_CHANGED/
  );
  await assert.rejects(
    buy(member, "silver_screen", 1000),
    /COSMETIC_PRICE_CHANGED/
  );
  assert.equal((await buy(ordinary, "silver_screen", 1000)).balance, 6000);
  const request = randomUUID();
  const purchase = await buy(member, "violet_dusk", 1350, 2, request);
  assert.equal(purchase.balance, 4300);
  assert.equal(find(purchase, "violet_dusk").quantity, 2);
  assert.equal((await buy(member, "obsidian_seal", 650)).balance, 3650);
  await db.query(
    "update public.pro_access_grants set expires_at=clock_timestamp()-interval '1 second' where user_id=$1",
    [member]
  );
  const retry = await buy(member, "violet_dusk", 1350, 2, request);
  assert.equal(retry.balance, 3650);
  assert.equal(find(retry, "violet_dusk").quantity, 2);
  assert.equal(find(retry, "violet_dusk").price, 1500);
  assert.equal(find(retry, "violet_dusk").regularPrice, undefined);
  await assert.rejects(
    buy(member, "violet_dusk", 1350),
    /COSMETIC_PRICE_CHANGED/
  );
  assert.equal((await buy(member, "violet_dusk", 1500)).balance, 2150);
  const { rows } = await db.query(
    "select quantity, price_paid from public.card_cosmetic_purchases where user_id=$1 and cosmetic_id='violet_dusk'",
    [member]
  );
  assert.deepEqual(
    rows.map(row => [row.quantity, Number(row.price_paid)]),
    [[3, 4200]]
  );
});

test("cosmetics charge once per order, reserve one copy per card, and release copies on transfer", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  // This fixture covers the permanent shop; seasonal offers have their own test.
  await db.exec(`update public.christmas_event
    set starts_on=current_date+2, ends_on=current_date+17`);
  const user = randomUUID();
  const other = randomUUID();
  await db.query(
    "insert into auth.users(id,raw_user_meta_data) values($1,jsonb_build_object('pseudo','ShopBuyer')),($2,jsonb_build_object('pseudo','ShopOther'))",
    [user, other]
  );
  await db.query(
    "update public.user_profiles set karas_balance=6400 where user_id=$1",
    [user]
  );
  const type = (
    await db.query(
      "insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source) values('test-shop','Shop Card','ANIME/MANGA','LR','https://example.test/card.png','test') returning id"
    )
  ).rows[0].id;
  const card = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'SSR') returning id",
      [user, type]
    )
  ).rows[0].id;
  const ssrType = (
    await db.query(
      "insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source) values('test-shop-ssr','SSR Card','ANIME/MANGA','SSR','https://example.test/ssr.png','test') returning id"
    )
  ).rows[0].id;
  const ssrCard = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'LR') returning id",
      [user, ssrType]
    )
  ).rows[0].id;
  const call = async (player, sql, bindings = []) => {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      player
    ]);
    await db.exec("set role authenticated");
    try {
      return (await db.query(sql, bindings)).rows[0]?.result;
    } finally {
      await db.exec("reset role");
      await db.query("select set_config('request.jwt.claim.sub','',false)");
    }
  };
  const shop = player =>
    call(player, "select public.get_card_cosmetic_shop() result");
  const buy = (id, price, quantity = 1, request = randomUUID(), buyer = user) =>
    call(buyer, "select public.buy_card_cosmetic($1,$2,$3,$4) result", [
      id,
      price,
      quantity,
      request
    ]);
  const equip = (player, kind, id, copy = card) =>
    call(player, "select public.set_card_cosmetic($1,$2,$3)", [copy, kind, id]);
  const inventory = player =>
    call(player, "select public.get_my_card_cosmetics() result");
  const chooseBack = (player, id) =>
    call(player, "select public.set_my_invocation_card_back($1) result", [id]);
  const selectedBack = player =>
    call(player, "select cosmetic_id result from public.invocation_card_backs");

  const initial = await shop(user);
  assert.equal(initial.invocationBack, null);
  assert.equal(initial.items.length, 65);
  for (const [id, price, oldPrice] of [
    ["silver_screen", 1000, 250],
    ["violet_dusk", 1500, 400]
  ]) {
    assert.deepEqual(
      initial.items.find(item => item.id === id),
      {
        id,
        kind: "filter",
        price,
        quantity: 0,
        available: 0
      }
    );
    await assert.rejects(buy(id, oldPrice), /COSMETIC_PRICE_CHANGED/);
  }
  const animationPrices = {
    burned_card: [1500, 2000],
    showcase_vhs: [1500, 2000],
    showcase_sakura: [1500, 2000],
    showcase_love: [1000, 1500],
    showcase_sparkles: [1000, 1500],
    showcase_frost: [1000, 1500],
    showcase_rain: [1000, 1500],
    cracked_glass: [1000, 1500],
    showcase_embers: [1000, 1500],
    showcase_cyber: [1000, 1500],
    frame_halo: [250, 500]
  };
  for (const [effect, [ssr, lr]] of Object.entries(animationPrices)) {
    assert.ok(!initial.items.some(item => item.id === effect));
    await assert.rejects(buy(effect, 900), /COSMETIC_UNAVAILABLE/);
    for (const [rarity, price] of [
      ["ssr", ssr],
      ["lr", lr]
    ]) {
      const id = `${effect}_${rarity}`;
      assert.deepEqual(
        initial.items.find(item => item.id === id),
        {
          id,
          kind: "animation",
          price,
          quantity: 0,
          available: 0
        }
      );
    }
  }
  for (const color of ["blue", "violet", "red", "gold", "green", "black"]) {
    for (const [rarity, price] of [
      ["ssr", 250],
      ["lr", 500]
    ]) {
      const id = `frame_halo_${color}_${rarity}`;
      assert.deepEqual(
        initial.items.find(item => item.id === id),
        {
          id,
          kind: "animation",
          price,
          quantity: 0,
          available: 0
        }
      );
    }
  }
  await assert.rejects(buy("frame_halo_ssr", 500), /COSMETIC_PRICE_CHANGED/);
  await assert.rejects(
    buy("frame_halo_black_lr", 1000),
    /COSMETIC_PRICE_CHANGED/
  );
  assert.ok(!initial.items.some(item => item.id === "prism_sweep"));
  await assert.rejects(buy("prism_sweep", 450), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("ember_aura", 900), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("showcase_lightning", 900), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("showcase_feathers", 900), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("showcase_velvet", 900), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("showcase_mist", 900), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(
    buy("showcase_frost_ssr", 900),
    /COSMETIC_PRICE_CHANGED/
  );
  await assert.rejects(buy("showcase_frost_lr", 900), /COSMETIC_PRICE_CHANGED/);
  assert.deepEqual(
    initial.items
      .filter(item => item.id.startsWith("showcase_"))
      .map(item => item.id)
      .sort(),
    Object.keys(animationPrices)
      .filter(id => id.startsWith("showcase_"))
      .flatMap(id => [`${id}_lr`, `${id}_ssr`])
      .sort()
  );
  const infinityOffers = Object.fromEntries(
    initial.items
      .filter(item => item.id.startsWith("infinity_"))
      .map(({ id, ...offer }) => [id, offer])
  );
  const infinityPrices = {
    lightning: {
      colors: ["", "_violet", "_blue", "_gold", "_red", "_black"],
      variants: [
        ["", 2500],
        ["_ssr", 2000]
      ]
    },
    reflection: {
      colors: ["_blue", "_gold", "_original", "_red", "_violet"],
      variants: [
        ["", 1000],
        ["_ssr", 500]
      ]
    }
  };
  assert.deepEqual(
    infinityOffers,
    Object.fromEntries(
      Object.entries(infinityPrices).flatMap(([effect, { colors, variants }]) =>
        colors.flatMap(color =>
          variants.map(([suffix, price]) => [
            `infinity_${effect}${color}${suffix}`,
            { kind: "animation", price, quantity: 0, available: 0 }
          ])
        )
      )
    )
  );
  assert.deepEqual(
    initial.items.filter(item =>
      ["violet_mist", "midnight_sakura"].includes(item.id)
    ),
    [
      {
        id: "violet_mist",
        kind: "back",
        price: 650,
        quantity: 0,
        available: 0
      },
      {
        id: "midnight_sakura",
        kind: "back",
        price: 1200,
        quantity: 0,
        available: 0
      }
    ]
  );
  for (const id of ["bleach_back", "naruto_back", "one_piece_back"]) {
    assert.deepEqual(
      initial.items.find(item => item.id === id),
      {
        id,
        kind: "back",
        price: 1200,
        quantity: 0,
        available: 0
      }
    );
  }
  assert.ok(initial.items.every(item => item.quantity === 0));
  await assert.rejects(
    buy("showcase_cyber_lr", 1500, 0),
    /INVALID_COSMETIC_QUANTITY/
  );
  await assert.rejects(
    buy("showcase_cyber_lr", 1500, 2147483647),
    /INSUFFICIENT_KARAS/
  );
  await assert.rejects(buy("velvet_shadow", 350), /COSMETIC_UNAVAILABLE/);
  await assert.rejects(buy("showcase_cyber_lr", 1), /COSMETIC_PRICE_CHANGED/);
  await assert.rejects(
    equip(user, "animation", "showcase_cyber_lr"),
    /COSMETIC_NOT_OWNED/
  );
  assert.equal((await shop(user)).balance, 6400);

  const order = randomUUID();
  const bought = await buy("showcase_cyber_lr", 1500, 2, order);
  assert.equal(bought.balance, 3400);
  assert.equal(
    bought.items.find(item => item.id === "showcase_cyber_lr").quantity,
    2
  );
  assert.deepEqual(await buy("showcase_cyber_lr", 1500, 2, order), bought);
  await assert.rejects(
    buy("showcase_cyber_lr", 1500, 1, order),
    /COSMETIC_REQUEST_MISMATCH/
  );
  const another = await buy("showcase_cyber_lr", 1500);
  assert.equal(another.balance, 1900);
  assert.equal(
    another.items.find(item => item.id === "showcase_cyber_lr").quantity,
    3
  );
  assert.equal((await buy("silver_screen", 1000)).balance, 900);
  await buy("obsidian_seal", 650);
  assert.equal((await shop(user)).balance, 250);
  await assert.rejects(buy("astral_atlas", 1200), /INSUFFICIENT_KARAS/);
  assert.deepEqual(
    (
      await db.query(
        "select price_paid from public.card_cosmetic_purchases where user_id=$1 order by price_paid",
        [user]
      )
    ).rows.map(row => Number(row.price_paid)),
    [650, 1000, 4500]
  );

  await assert.rejects(
    equip(other, "animation", "showcase_cyber_lr"),
    /CARD_NOT_OWNED/
  );
  await assert.rejects(
    equip(user, "back", "obsidian_seal"),
    /INVALID_COSMETIC_KIND/
  );
  await assert.rejects(
    chooseBack(other, "obsidian_seal"),
    /COSMETIC_NOT_OWNED/
  );
  await assert.rejects(
    chooseBack(user, "showcase_cyber_lr"),
    /COSMETIC_NOT_OWNED/
  );
  await assert.rejects(buy("obsidian_seal", 650), /COSMETIC_ALREADY_OWNED/);
  await assert.rejects(
    buy("astral_atlas", 1200, 2),
    /INVALID_COSMETIC_QUANTITY/
  );
  await assert.rejects(
    equip(user, "filter", "obsidian_seal"),
    /COSMETIC_NOT_OWNED/
  );
  await equip(user, "animation", "showcase_cyber_lr");
  await assert.rejects(
    equip(user, "filter", "silver_screen"),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(user, "filter", "silver_screen", ssrCard);
  assert.equal(
    (await chooseBack(user, "obsidian_seal")).invocationBack,
    "obsidian_seal"
  );
  assert.equal(await selectedBack(user), "obsidian_seal");
  assert.equal(await selectedBack(other), undefined);
  const moreCards = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) select $1,$2,'LR' from generate_series(1,3) returning id",
      [user, type]
    )
  ).rows.map(row => row.id);
  await equip(user, "animation", "showcase_cyber_lr", moreCards[0]);
  await equip(user, "animation", "showcase_cyber_lr", moreCards[1]);
  await equip(user, "animation", "showcase_cyber_lr", moreCards[1]);
  await assert.rejects(
    equip(user, "animation", "showcase_cyber_lr", moreCards[2]),
    /COSMETIC_COPIES_EXHAUSTED/
  );
  assert.deepEqual((await inventory(user)).copies.showcase_cyber_lr, {
    quantity: 3,
    available: 0
  });
  await equip(user, "animation", null, moreCards[0]);
  await equip(user, "animation", "showcase_cyber_lr", moreCards[2]);
  await equip(user, "animation", null, moreCards[1]);
  await equip(user, "animation", null, moreCards[2]);
  await assert.rejects(
    equip(user, "animation", "showcase_cyber_lr", ssrCard),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await db.query(
    "update public.user_profiles set karas_balance=karas_balance+1000 where user_id=$1",
    [user]
  );
  await buy("showcase_cyber_ssr", 1000);
  await assert.rejects(
    equip(user, "animation", "showcase_cyber_ssr"),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(user, "animation", "showcase_cyber_ssr", ssrCard);
  assert.deepEqual((await inventory(user)).equipped[ssrCard], {
    animation: "showcase_cyber_ssr",
    filter: "silver_screen"
  });
  await equip(user, "filter", null, ssrCard);
  assert.deepEqual((await inventory(user)).equipped[ssrCard], {
    animation: "showcase_cyber_ssr"
  });
  await equip(user, "animation", null, ssrCard);

  await db.query("update public.user_cards set user_id=$1 where id=$2", [
    other,
    card
  ]);
  assert.deepEqual((await inventory(user)).equipped, {});
  assert.deepEqual((await inventory(other)).equipped, {});
  assert.equal((await shop(user)).invocationBack, "obsidian_seal");
  assert.deepEqual((await inventory(user)).copies, {
    obsidian_seal: { quantity: 1, available: 1 },
    showcase_cyber_lr: { quantity: 3, available: 3 },
    showcase_cyber_ssr: { quantity: 1, available: 1 },
    silver_screen: { quantity: 1, available: 1 }
  });

  await db.query(
    "update public.user_profiles set karas_balance=12950 where user_id=$1",
    [other]
  );
  for (const [id, price] of [
    ["violet_mist", 650],
    ["midnight_sakura", 1200],
    ["bleach_back", 1200],
    ["naruto_back", 1200],
    ["one_piece_back", 1200]
  ]) {
    const purchased = await buy(id, price, 1, randomUUID(), other);
    assert.equal(purchased.items.find(item => item.id === id).quantity, 1);
    assert.equal((await chooseBack(other, id)).invocationBack, id);
    assert.equal(await selectedBack(other), id);
  }
  await assert.rejects(
    equip(other, "animation", "infinity_lightning"),
    /COSMETIC_NOT_OWNED/
  );
  await assert.rejects(
    buy("infinity_lightning", 900, 1, randomUUID(), other),
    /COSMETIC_PRICE_CHANGED/
  );
  const lightning = await buy(
    "infinity_lightning",
    2500,
    3,
    randomUUID(),
    other
  );
  assert.equal(lightning.balance, 0);
  assert.equal(
    lightning.items.find(item => item.id === "infinity_lightning").quantity,
    3
  );
  await assert.rejects(
    equip(other, "animation", "infinity_lightning"),
    /COSMETIC_CARD_INELIGIBLE/
  );
  assert.deepEqual((await inventory(other)).equipped[card], undefined);
  assert.equal((await chooseBack(other, null)).invocationBack, null);
  assert.equal(await selectedBack(other), undefined);
  assert.equal(await selectedBack(user), "obsidian_seal");
  await db.query(
    "update public.user_profiles set karas_balance=2000 where user_id=$1",
    [other]
  );
  await buy("infinity_lightning_ssr", 2000, 1, randomUUID(), other);

  const copiesByName = {};
  for (const { name, rarity, shiny, evolved, edition, eligible } of [
    { name: "common", rarity: "C" },
    { name: "normal-ssr", rarity: "SSR" },
    { name: "shiny", rarity: "LR", shiny: true },
    { name: "infinity-lr", rarity: "LR", evolved: true, eligible: true },
    {
      name: "infinity-ssr",
      rarity: "SSR",
      shiny: true,
      evolved: true,
      eligible: true
    },
    { name: "edition", rarity: "LR", edition: true }
  ]) {
    const catalogueId = (
      await db.query(
        "insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source,event_only) values($1,$1,'ANIME/MANGA',$2,'https://example.test/card.png','test',$3) returning id",
        [name, rarity, Boolean(edition)]
      )
    ).rows[0].id;
    const copy = (
      await db.query(
        "insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved) values($1,$2,$3,$4,$5) returning id",
        [other, catalogueId, rarity, Boolean(shiny), Boolean(evolved)]
      )
    ).rows[0].id;
    copiesByName[name] = copy;
    if (eligible) {
      const id =
        rarity === "SSR" ? "infinity_lightning_ssr" : "infinity_lightning";
      const wrongRarity =
        rarity === "SSR" ? "infinity_lightning" : "infinity_lightning_ssr";
      await assert.rejects(
        equip(other, "animation", wrongRarity, copy),
        /COSMETIC_CARD_INELIGIBLE/
      );
      await equip(other, "animation", id, copy);
      assert.deepEqual((await inventory(other)).equipped[copy], {
        finish: id
      });
    } else {
      await assert.rejects(
        equip(other, "animation", "infinity_lightning", copy),
        /COSMETIC_CARD_INELIGIBLE/
      );
    }
    if (edition) {
      assert.deepEqual((await inventory(other)).specialEditions, [catalogueId]);
      assert.deepEqual((await inventory(user)).specialEditions, []);
    }
  }

  const eligibleCard = copiesByName["infinity-lr"];
  const eligibleSsr = copiesByName["infinity-ssr"];
  const originalSsr = copiesByName["normal-ssr"];
  const cosmeticPage = (player, id, equippedOnly = false) =>
    call(
      player,
      "select public.get_collection_groups_page(p_cosmetic_id=>$1,p_cosmetic_equipped_only=>$2) result",
      [id, equippedOnly]
    );
  const pageCopies = page =>
    page.groups.flatMap(group => group.copies.map(copy => copy.instanceId));
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "infinity_lightning_ssr")),
    [eligibleSsr]
  );
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "infinity_lightning")),
    [eligibleCard]
  );
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "infinity_lightning_ssr", true)),
    [eligibleSsr]
  );
  assert.deepEqual(
    pageCopies(await cosmeticPage(user, "infinity_lightning_ssr", true)),
    []
  );
  await assert.rejects(
    cosmeticPage(other, "obsidian_seal"),
    /COLLECTION_PAGE_INVALID/
  );
  await equip(other, "finish", null, eligibleSsr);
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "infinity_lightning_ssr", true)),
    []
  );
  await db.query(
    "update public.user_profiles set karas_balance=1500 where user_id=$1",
    [other]
  );
  assert.equal(
    (await buy("violet_dusk", 1500, 1, randomUUID(), other)).balance,
    0
  );
  await assert.rejects(
    equip(other, "filter", "violet_dusk", originalSsr),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(other, "filter", "violet_dusk", card);
  assert.equal((await inventory(other)).equipped[card].filter, "violet_dusk");
  await db.query(
    "update public.user_profiles set karas_balance=22500 where user_id=$1",
    [other]
  );
  for (const id of [
    "infinity_lightning_violet",
    "infinity_lightning_blue",
    "infinity_lightning_gold",
    "infinity_lightning_red",
    "infinity_lightning_black"
  ]) {
    const purchase = await buy(id, 2500, 1, randomUUID(), other);
    assert.equal(purchase.items.find(item => item.id === id).available, 1);
    await assert.rejects(
      equip(other, "animation", id),
      /COSMETIC_CARD_INELIGIBLE/
    );
    await equip(other, "animation", id, eligibleCard);
    assert.deepEqual((await inventory(other)).copies[id], {
      quantity: 1,
      available: 0
    });
    assert.equal((await inventory(other)).equipped[eligibleCard].finish, id);
    const ssrId = `${id}_ssr`;
    await buy(ssrId, 2000, 1, randomUUID(), other);
    await assert.rejects(
      equip(other, "animation", ssrId, eligibleCard),
      /COSMETIC_CARD_INELIGIBLE/
    );
    await assert.rejects(
      equip(other, "animation", id, eligibleSsr),
      /COSMETIC_CARD_INELIGIBLE/
    );
    await equip(other, "animation", ssrId, eligibleSsr);
    assert.deepEqual((await inventory(other)).copies[ssrId], {
      quantity: 1,
      available: 0
    });
  }
  assert.equal((await shop(other)).balance, 0);
  assert.deepEqual((await inventory(other)).copies.infinity_lightning, {
    quantity: 3,
    available: 3
  });

  await db.query(
    "update public.user_profiles set karas_balance=2500 where user_id=$1",
    [other]
  );
  const reflections = await buy(
    "infinity_reflection_blue",
    1000,
    2,
    randomUUID(),
    other
  );
  assert.equal(reflections.balance, 500);
  const reflectionsSsr = await buy(
    "infinity_reflection_blue_ssr",
    500,
    1,
    randomUUID(),
    other
  );
  assert.equal(reflectionsSsr.balance, 0);
  for (const incompatible of [
    card,
    originalSsr,
    copiesByName.shiny,
    copiesByName.edition
  ]) {
    await assert.rejects(
      equip(other, "animation", "infinity_reflection_blue", incompatible),
      /COSMETIC_CARD_INELIGIBLE/
    );
  }
  for (const [compatible, wrongCard, id] of [
    [eligibleCard, eligibleSsr, "infinity_reflection_blue"],
    [eligibleSsr, eligibleCard, "infinity_reflection_blue_ssr"]
  ]) {
    await assert.rejects(
      equip(other, "animation", id, wrongCard),
      /COSMETIC_CARD_INELIGIBLE/
    );
    await equip(other, "animation", id, compatible);
    assert.equal((await inventory(other)).equipped[compatible].finish, id);
  }
  assert.deepEqual((await inventory(other)).copies.infinity_reflection_blue, {
    quantity: 2,
    available: 1
  });
  assert.deepEqual(
    (await inventory(other)).copies.infinity_reflection_blue_ssr,
    { quantity: 1, available: 0 }
  );

  await db.query(
    "update public.user_profiles set karas_balance=2500 where user_id=$1",
    [other]
  );
  const original = await buy(
    "infinity_reflection_original",
    1000,
    2,
    randomUUID(),
    other
  );
  assert.equal(original.balance, 500);
  const originalSsrOffer = await buy(
    "infinity_reflection_original_ssr",
    500,
    1,
    randomUUID(),
    other
  );
  assert.equal(originalSsrOffer.balance, 0);
  await assert.rejects(
    equip(other, "animation", "infinity_reflection_original", originalSsr),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await assert.rejects(
    equip(other, "animation", "infinity_reflection_original_ssr", originalSsr),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(
    other,
    "animation",
    "infinity_reflection_original_ssr",
    eligibleSsr
  );
  await equip(other, "animation", "infinity_reflection_original", eligibleCard);
  assert.deepEqual(
    (await inventory(other)).copies.infinity_reflection_original,
    {
      quantity: 2,
      available: 1
    }
  );
  assert.equal(
    (await inventory(other)).copies.infinity_reflection_blue.available,
    2
  );

  const privateAccess = call(
    other,
    "select price_paid result from public.card_cosmetic_purchases"
  );
  await assert.rejects(privateAccess, /permission denied/);

  await db.query(
    "update public.user_profiles set karas_balance=3500 where user_id=$1",
    [other]
  );
  await buy("showcase_sakura_ssr", 1500, 1, randomUUID(), other);
  const sakura = await buy("showcase_sakura_lr", 2000, 1, randomUUID(), other);
  assert.equal(sakura.balance, 0);
  await equip(other, "animation", "showcase_sakura_ssr", originalSsr);
  await equip(other, "animation", "showcase_sakura_lr", card);
  const sakuraCopies = (await inventory(other)).copies;
  for (const id of ["showcase_sakura_ssr", "showcase_sakura_lr"]) {
    assert.deepEqual(sakuraCopies[id], { quantity: 1, available: 0 });
  }
  await db.query(
    "update public.user_profiles set karas_balance=1000 where user_id=$1",
    [other]
  );
  assert.equal(
    (await buy("frame_halo_lr", 500, 2, randomUUID(), other)).balance,
    0
  );
  await assert.rejects(
    equip(other, "animation", "frame_halo_lr", copiesByName.common),
    /COSMETIC_CARD_INELIGIBLE/
  );
  const compatibleHalo = await cosmeticPage(other, "frame_halo_lr", false);
  assert.ok(pageCopies(compatibleHalo).includes(card));
  assert.ok(!pageCopies(compatibleHalo).includes(copiesByName.common));
  assert.ok(!pageCopies(compatibleHalo).includes(originalSsr));
  await equip(other, "animation", "frame_halo_lr", card);
  await equip(other, "animation", "frame_halo_lr", copiesByName.shiny);
  assert.deepEqual((await inventory(other)).copies.frame_halo_lr, {
    quantity: 2,
    available: 0
  });
  assert.deepEqual(
    new Set(pageCopies(await cosmeticPage(other, "frame_halo_lr", true))),
    new Set([card, copiesByName.shiny])
  );
  await db.query(
    "update public.user_profiles set karas_balance=1500 where user_id=$1",
    [other]
  );
  assert.equal(
    (await buy("cracked_glass_lr", 1500, 1, randomUUID(), other)).balance,
    0
  );
  await equip(other, "animation", "cracked_glass_lr", copiesByName.shiny);
  await db.query(
    "update public.user_profiles set is_public=true where user_id=$1",
    [other]
  );
  const saveShowcase = await call(
    other,
    "select public.update_profile('',null,array[$1::uuid]) result",
    [copiesByName.shiny]
  );
  const readShowcase = () =>
    call(user, "select public.get_profile($1::text) result", [other]);
  assert.equal(saveShowcase.featuredCards[0].instanceId, copiesByName.shiny);
  assert.equal(
    saveShowcase.featuredCards[0].cosmetics.animation,
    "cracked_glass_lr"
  );
  assert.equal(
    (await readShowcase()).featuredCards[0].cosmetics.animation,
    "cracked_glass_lr"
  );
  assert.equal(
    (await readShowcase()).featuredCards[0].cosmetics.finish,
    "frame_halo_lr"
  );
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [other]
  );
  assert.deepEqual((await readShowcase()).featuredCards, []);
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "cracked_glass_lr", true)),
    [copiesByName.shiny]
  );
  assert.deepEqual((await inventory(other)).copies.frame_halo_lr, {
    quantity: 2,
    available: 0
  });
  await equip(other, "finish", null, copiesByName.shiny);
  assert.deepEqual((await inventory(other)).copies.frame_halo_lr, {
    quantity: 2,
    available: 1
  });
  await db.query(
    "insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid) values($1,'prism_sweep',450)",
    [other]
  );
  await equip(other, "animation", "prism_sweep", originalSsr);
  assert.equal(
    (await inventory(other)).equipped[originalSsr].animation,
    "prism_sweep"
  );
  assert.equal(
    (await inventory(other)).copies.showcase_sakura_ssr.available,
    1
  );

  await db.query(
    "update public.user_profiles set karas_balance=4000 where user_id=$1",
    [other]
  );
  const burned = await buy("burned_card_lr", 2000, 2, randomUUID(), other);
  assert.equal(burned.balance, 0);
  await equip(other, "animation", "burned_card_lr", card);
  await equip(other, "animation", "burned_card_lr", eligibleCard);
  assert.deepEqual(
    new Set(pageCopies(await cosmeticPage(other, "burned_card_lr", true))),
    new Set([card, eligibleCard])
  );
  await db.query(
    "insert into public.card_cosmetic_purchases(user_id,cosmetic_id,price_paid) values($1,'burned_card',900)",
    [other]
  );
  await equip(other, "animation", "burned_card", copiesByName.common);
  assert.deepEqual(pageCopies(await cosmeticPage(other, "burned_card", true)), [
    copiesByName.common
  ]);

  await db.query(
    "update public.user_profiles set karas_balance=750 where user_id=$1",
    [other]
  );
  await buy("frame_halo_gold_ssr", 250, 1, randomUUID(), other);
  const haloPurchase = await buy(
    "frame_halo_black_lr",
    500,
    1,
    randomUUID(),
    other
  );
  assert.equal(haloPurchase.balance, 0);
  await assert.rejects(
    equip(other, "animation", "frame_halo_gold_ssr", eligibleCard),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await assert.rejects(
    equip(other, "animation", "frame_halo_black_lr", eligibleSsr),
    /COSMETIC_CARD_INELIGIBLE/
  );
  await equip(other, "animation", "frame_halo_gold_ssr", eligibleSsr);
  await equip(other, "animation", "frame_halo_black_lr", eligibleCard);
  const halos = await inventory(other);
  assert.equal(halos.equipped[eligibleSsr].finish, "frame_halo_gold_ssr");
  assert.equal(halos.equipped[eligibleCard].finish, "frame_halo_black_lr");
  assert.equal(halos.equipped[card].finish, "frame_halo_lr");
  assert.deepEqual(halos.copies.frame_halo_lr, { quantity: 2, available: 1 });
  assert.deepEqual(
    pageCopies(await cosmeticPage(other, "frame_halo_black_lr", true)),
    [eligibleCard]
  );

  await db.query(
    "update public.user_profiles set karas_balance=10000 where user_id=$1",
    [other]
  );
  for (const [id, price, compatible, incompatible] of [
    ["showcase_love_ssr", 1000, eligibleSsr, eligibleCard],
    ["showcase_love_lr", 1500, eligibleCard, eligibleSsr],
    ["showcase_sparkles_ssr", 1000, eligibleSsr, eligibleCard],
    ["showcase_sparkles_lr", 1500, eligibleCard, eligibleSsr],
    ["showcase_frost_ssr", 1000, eligibleSsr, eligibleCard],
    ["showcase_frost_lr", 1500, eligibleCard, eligibleSsr],
    ["showcase_rain_ssr", 1000, eligibleSsr, eligibleCard],
    ["showcase_rain_lr", 1500, eligibleCard, eligibleSsr]
  ]) {
    const purchase = await buy(id, price, 1, randomUUID(), other);
    assert.equal(purchase.items.find(item => item.id === id)?.available, 1);
    await assert.rejects(
      equip(other, "animation", id, incompatible),
      /COSMETIC_CARD_INELIGIBLE/
    );
    await equip(other, "animation", id, compatible);
    assert.deepEqual(pageCopies(await cosmeticPage(other, id, true)), [
      compatible
    ]);
  }

  assert.equal((await shop(other)).balance, 0);
  const saveLoadout = changes =>
    call(other, "select public.set_card_cosmetic_loadout($1,$2) result", [
      eligibleCard,
      JSON.stringify(changes)
    ]);
  await assert.rejects(
    saveLoadout({
      animation: "showcase_sparkles_lr",
      finish: "infinity_lightning_ssr"
    }),
    /COSMETIC_CARD_INELIGIBLE/
  );
  assert.equal(
    (await inventory(other)).equipped[eligibleCard].animation,
    "showcase_rain_lr"
  );
  assert.equal(
    (await inventory(other)).equipped[eligibleCard].finish,
    "frame_halo_black_lr"
  );
  const combined = await saveLoadout({
    finish: "infinity_lightning",
    animation: "showcase_rain_lr"
  });
  assert.deepEqual(combined.equipped[eligibleCard], {
    finish: "infinity_lightning",
    animation: "showcase_rain_lr"
  });
  await assert.rejects(
    saveLoadout({ filter: "violet_dusk" }),
    /COSMETIC_COPIES_EXHAUSTED/
  );
  assert.deepEqual(
    (await inventory(other)).equipped[eligibleCard],
    combined.equipped[eligibleCard]
  );
  await equip(other, "filter", null, card);
  const replaced = await saveLoadout({ filter: "violet_dusk" });
  assert.deepEqual(replaced.equipped[eligibleCard], {
    finish: "infinity_lightning",
    filter: "violet_dusk"
  });
  const reset = await saveLoadout({
    finish: null,
    animation: null,
    filter: null
  });
  assert.equal(reset.equipped[eligibleCard], undefined);
  await db.query(
    "insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid) values($1,'showcase_frost',2,1800)",
    [other]
  );
  await equip(other, "animation", "showcase_frost", copiesByName.common);
  const frostInventory = await inventory(other);
  assert.deepEqual(frostInventory.copies.showcase_frost, {
    quantity: 2,
    available: 1
  });
  assert.equal(
    frostInventory.equipped[copiesByName.common].animation,
    "showcase_frost"
  );

  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz"
  );
  await db.query(
    "update auth.users set banned_until = now()+interval '1 day' where id=$1",
    [user]
  );
  await assert.rejects(buy("astral_atlas", 1200), /ACCOUNT_BANNED/);
});

test("Infinity rarity split preserves previously equipped copies and total ownership", async t => {
  const directory = new URL("../supabase/migrations/", import.meta.url);
  const name = "20261130141600_split_infinity_cosmetics_by_rarity.sql";
  const migrations = readdirSync(directory)
    .filter(file => file.endsWith(".sql") && file < name)
    .sort();
  const { db } = await replayMigrations({ migrations });
  t.after(() => db.close());
  const player = randomUUID();
  await db.query(
    'insert into auth.users(id,raw_user_meta_data) values ($1,\'{"pseudo":"SplitCosmetics"}\')',
    [player]
  );
  const cards = {};
  for (const rarity of ["SSR", "LR"]) {
    const {
      rows: [{ id }]
    } = await db.query(
      `with catalogue as (
        insert into public.cards(source_id,nom,categorie,rarete_base,image_url,source)
        values($1,$1,'ANIME/MANGA',$2,'https://example.test/card.png','test') returning id
      ) insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
        select $3,id,$2,true,$2='SSR' from catalogue returning id`,
      [`split-${rarity}`, rarity, player]
    );
    cards[rarity] = id;
  }
  await db.query(
    `insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid) values
      ($1,'infinity_reflection_blue',3,2700), ($1,'infinity_lightning',1,900),
      ($1,'infinity_lightning_violet',1,900)`,
    [player]
  );
  for (const card of Object.values(cards)) {
    await db.query(
      "insert into public.card_cosmetic_equipment(card_id,user_id,kind,cosmetic_id) values($1,$2,'animation','infinity_reflection_blue')",
      [card, player]
    );
  }
  const {
    rows: [{ id: otherSsr }]
  } = await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,is_evolved,is_shiny)
      select user_id,card_id,rarity,is_evolved,is_shiny from public.user_cards where id=$1 returning id`,
    [cards.SSR]
  );
  await db.query(
    "insert into public.card_cosmetic_equipment(card_id,user_id,kind,cosmetic_id) values($1,$2,'animation','infinity_lightning_violet')",
    [otherSsr, player]
  );
  const migration = readFileSync(new URL(name, directory), "utf8");
  for (let attempt = 0; attempt < 2; attempt++) {
    await db.exec(migration);
    const inventory = await db.query(
      "select cosmetic_id,quantity,price_paid from public.card_cosmetic_purchases where user_id=$1 order by cosmetic_id",
      [player]
    );
    assert.deepEqual(
      inventory.rows.map(row => [
        row.cosmetic_id,
        row.quantity,
        Number(row.price_paid)
      ]),
      [
        ["infinity_lightning", 1, 900],
        ["infinity_lightning_violet_ssr", 1, 900],
        ["infinity_reflection_blue", 2, 1800],
        ["infinity_reflection_blue_ssr", 1, 900]
      ]
    );
    const equipped = await db.query(
      "select card_id,cosmetic_id from public.card_cosmetic_equipment where user_id=$1",
      [player]
    );
    assert.deepEqual(
      Object.fromEntries(
        equipped.rows.map(row => [row.card_id, row.cosmetic_id])
      ),
      {
        [cards.SSR]: "infinity_reflection_blue_ssr",
        [cards.LR]: "infinity_reflection_blue",
        [otherSsr]: "infinity_lightning_violet_ssr"
      }
    );
  }
});

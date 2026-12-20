import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("SSR Infinity belongs to normal discovery and never mints a Shiny LR on promotion", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const a = "72000000-0000-4000-8000-000000000001";
  const b = "72000000-0000-4000-8000-000000000002";
  for (const [id, pseudo] of [
    [a, "InfinityOwner"],
    [b, "NormalOwner"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2::jsonb)",
      [id, JSON.stringify({ pseudo })]
    );
  }
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  const card = (
    await db.query(
      "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values('test','promote','PROMOTE','ANIME/MANGA','Test','SSR','image') returning id"
    )
  ).rows[0].id;
  const copies = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) select $1,$2,'SSR' from generate_series(1,5) returning id",
      [a, card]
    )
  ).rows.map(c => c.id);
  const fusion = (
    await db.query("select public.evolve_ssr_card($1::uuid[]) f", [copies])
  ).rows[0].f.instanceId;
  await db.query("update public.user_cards set is_locked=true where id=$1", [
    fusion
  ]);
  const legacy = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity,is_shiny) values ($1,$2,'SSR',true) returning id",
      [a, card]
    )
  ).rows[0].id;
  const normal = (
    await db.query(
      "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'SSR') returning id",
      [b, card]
    )
  ).rows[0].id;
  const discover = async (shiny = false) =>
    (
      await db.query("select public.get_card_discovery($1,0,12,$2) d", [
        card,
        shiny
      ])
    ).rows[0].d;
  for (const shiny of [false, true]) {
    const d = await discover(shiny);
    assert.equal(d.ownerCount, 2);
    assert.equal(d.card.shiny, false);
    assert.equal(d.owners.find(o => o.id === a).copies, 2);
    assert.equal(d.owners.find(o => o.id === a).hasInfinity, true);
    assert.equal(d.owners.find(o => o.id === b).hasInfinity, false);
  }
  await db.query("update public.cards set rarete_base='LR' where id=$1", [
    card
  ]);
  const after = await discover();
  assert.equal(after.ownerCount, 2);
  assert.equal(after.owners.find(o => o.id === b).firstLrCopy, true);
  assert.equal((await discover(true)).ownerCount, 0);
  assert.equal(
    (
      await db.query(
        "select count(*)::int n from public.user_cards where id in ($1,$2) and user_id=$3 and rarity='LR' and is_evolved and not is_shiny and is_locked=(id=$1)",
        [fusion, legacy, a]
      )
    ).rows[0].n,
    2
  );
  assert.deepEqual(
    (
      await db.query(
        "select is_shiny,card_instance_id from public.first_lr_copies where card_id=$1",
        [card]
      )
    ).rows,
    [{ is_shiny: false, card_instance_id: normal }]
  );
  await assert.rejects(
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved) values ($1,$2,'SSR',true,true)",
      [a, card]
    ),
    /SSR_CARD_NOT_OWNED/
  );
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity,is_shiny) values ($1,$2,'LR',true)",
    [a, card]
  );
  await db.query("update public.cards set rarete_base='SSR' where id=$1", [
    card
  ]);
  await db.query("update public.cards set rarete_base='LR' where id=$1", [
    card
  ]);
  const shiny = await discover(true);
  assert.equal(shiny.ownerCount, 1);
  assert.equal(shiny.owners[0].firstLrCopy, true);
  assert.equal(shiny.owners[0].copies, 1);
  assert.equal((await discover()).ownerCount, 2);
  assert.equal(shiny.owners[0].hasInfinity, false);
  assert.equal(
    (await discover()).owners.find(o => o.id === a).hasInfinity,
    true
  );

  // The card has a Shiny LR #1 and an evolved copy in the same variant.
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved) values ($1,$2,'LR',true,true)",
    [a, card]
  );
  const mixed = (await discover(true)).owners[0];
  assert.equal(mixed.copies, 2);
  assert.equal(mixed.firstLrCopy, true);
  assert.equal(mixed.hasInfinity, true);
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [a]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [b]);
  assert.deepEqual((await discover(true)).owners, [
    { private: true, firstLrCopy: true }
  ]);
});

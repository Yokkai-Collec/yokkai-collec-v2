import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("Shiny catalogue counts current LR copies across owners, not old mints or SSR Infinity", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const a = "15000000-0000-4000-8000-000000000001";
  const b = "15000000-0000-4000-8000-000000000002";
  for (const [id, pseudo] of [
    [a, "Viewer"],
    [b, "PrivateOwner"]
  ]) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [id, JSON.stringify({ pseudo })]
    );
  }
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [b]
  );
  const ids = {};
  for (const [name, category, rarity] of [
    ["NEYMAR JR", "SPORT", "LR"],
    ["ACE", "ANIME/MANGA", "LR"],
    ["NORMAL", "SPORT", "LR"],
    ["FUSION", "SPORT", "SSR"]
  ]) {
    ids[name] = (
      await db.query(
        "insert into public.cards(source,source_id,nom,categorie,franchise,rarete_base,image_url) values('test',$1,$1,$2,'Collection',$3,'image') returning id",
        [name, category, rarity]
      )
    ).rows[0].id;
  }
  const neymar = ids["NEYMAR JR"];
  await db.query(
    "insert into public.card_franchises(card_id,franchise,position) values($1,'Football',1)",
    [neymar]
  );
  const grant = async (owner, card, shiny, evolved = false, locked = false) =>
    db.query(
      "insert into public.user_cards(user_id,card_id,rarity,is_shiny,is_evolved,is_locked) select $1,id,rarete_base,$3,$4,$5 from public.cards where id=$2",
      [owner, card, shiny, evolved, locked]
    );
  await grant(a, ids.NORMAL, false);
  await grant(a, ids.FUSION, true, true);
  await grant(b, neymar, true, false, true);
  await grant(b, neymar, false);
  await grant(a, neymar, true);
  await grant(b, ids.ACE, true, true);
  const read = async (
    q = "",
    category = "",
    rarity = "",
    offset = 0,
    limit = 24
  ) =>
    (
      await db.query(
        "select public.get_shiny_catalogue_page($1,$2,$3,$4,$5) result",
        [q, category, rarity, offset, limit]
      )
    ).rows[0].result;
  await db.exec("set role anon");
  await assert.rejects(read(), { code: "42501" });
  await db.exec("reset role; set role authenticated");
  await assert.rejects(read(), /AUTH_REQUIRED/);
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [a]);
  const all = await read();
  assert.equal(all.total, 2);
  assert.deepEqual(
    all.items.map(c => c.name),
    ["ACE", "NEYMAR JR"]
  );
  assert.equal(all.items[0].isEvolved, true);
  const filtered = await read("ney FOOT", '["SPORT","FILM"]', '["LR","SSR"]');
  assert.deepEqual(filtered, {
    total: 1,
    items: [
      {
        id: neymar,
        name: "NEYMAR JR",
        category: "SPORT",
        anime: "Collection",
        image: "image",
        rarity: "LR",
        shiny: true,
        isEvolved: false,
        shinyCopies: 2
      }
    ]
  });
  assert.deepEqual(await read("", "", "", 1, 1), {
    total: 2,
    items: filtered.items
  });
  assert.deepEqual(await read("", "", "", 2, 1), { total: 2, items: [] });
  assert.deepEqual(await read("", "", "SSR"), { total: 0, items: [] });
  assert.equal((await read("ney", "FILM")).total, 0);
  await db.exec("reset role");
  await db.query(
    "delete from public.user_cards where card_id=$1 and user_id=$2",
    [neymar, a]
  );
  assert.equal((await read("ney")).items[0].shinyCopies, 1);
  await db.query(
    "update public.user_cards set is_locked=false where card_id=$1 and is_shiny",
    [neymar]
  );
  await db.query(
    "delete from public.user_cards where card_id=$1 and is_shiny",
    [neymar]
  );
  assert.equal(
    (
      await db.query(
        "select * from public.first_lr_copies where card_id=$1 and is_shiny",
        [neymar]
      )
    ).rows.length,
    1
  );
  assert.deepEqual(await read("ney"), { total: 0, items: [] });
});

import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("large atomic destruction preserves ownership, protections, exact reward and every removal ledger row", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const player = "22010000-0000-4000-8000-000000000001",
    other = "22010000-0000-4000-8000-000000000002";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"Large220"}'),($2,'{"pseudo":"Other220"}')`,
    [player, other]
  );
  const card = (
    await db.query(`insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('large220','Large220','ANIME/MANGA','Scale220','C','https://example.test/card.png','test') returning id`)
  ).rows[0].id;
  const ids = (
    await db.query(
      `insert into public.user_cards(user_id,card_id,rarity) select $1,$2,'C' from generate_series(1,2501) returning id`,
      [player, card]
    )
  ).rows.map(r => r.id);
  const foreign = (
    await db.query(
      `insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'C') returning id`,
      [other, card]
    )
  ).rows[0].id;
  async function destroy(selected, fn = "discard_collection_selection") {
    await db.exec("begin; set local role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [
      player
    ]);
    try {
      const result = await db.query(`select public.${fn}($1::uuid[]) balance`, [
        selected
      ]);
      await db.exec("commit");
      return result.rows[0].balance;
    } catch (error) {
      await db.exec("rollback");
      throw error;
    }
  }
  await assert.rejects(destroy([...ids, foreign]), /CARD_NOT_OWNED/);
  await assert.rejects(destroy([...ids, ids[0]]), /CARD_SELECTION_INVALID/);
  await assert.rejects(
    destroy(Array(100001).fill(ids[0])),
    /CARD_SELECTION_TOO_LARGE/
  );
  await assert.rejects(
    destroy(ids, "discard_collection_cards"),
    /CARD_SELECTION_TOO_LARGE/
  );
  await db.query("update public.user_cards set is_locked=true where id=$1", [
    ids.at(-1)
  ]);
  await assert.rejects(destroy(ids), /CARD_LOCKED/);
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.user_cards where user_id=$1",
          [player]
        )
      ).rows[0].n
    ),
    2501
  );
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.regular_pack_card_transfers where from_user_id=$1",
          [player]
        )
      ).rows[0].n
    ),
    0
  );
  await db.query("update public.user_cards set is_locked=false where id=$1", [
    ids.at(-1)
  ]);
  const before = (
    await db.query(
      "select karas_balance from public.user_profiles where user_id=$1",
      [player]
    )
  ).rows[0].karas_balance;
  assert.equal(await destroy(ids), before + 2501);
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.regular_pack_card_transfers where from_user_id=$1 and transfer_type='removed'",
          [player]
        )
      ).rows[0].n
    ),
    2501
  );
  assert.equal(
    Number(
      (
        await db.query(
          "select count(*) n from public.user_cards where user_id=$1",
          [other]
        )
      ).rows[0].n
    ),
    1
  );
  for (const role of ["anon", "authenticated", "service_role"]) {
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'public.record_referral_pack_card_removals()','execute') p",
          [role]
        )
      ).rows[0].p,
      false
    );
    assert.equal(
      (
        await db.query(
          "select has_table_privilege($1,'public.deleted_banner_checks','select') p",
          [role]
        )
      ).rows[0].p,
      false
    );
  }
});

test("batch banner cleanup stays deferred, preserves replacement copies and clears only an actually unowned banner", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const player = "22020000-0000-4000-8000-000000000001";
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"Banner220"}')`,
    [player]
  );
  const card = (
    await db.query(`insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('banner220','Banner220','ANIME/MANGA','Scale220','C','https://example.test/card.png','test') returning id`)
  ).rows[0].id;
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'C')",
    [player, card]
  );
  await db.query(
    "update public.user_profiles set banner_card_id=$2 where user_id=$1",
    [player, card]
  );
  await db.exec("begin");
  await db.query("delete from public.user_cards where user_id=$1", [player]);
  await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) values($1,$2,'C')",
    [player, card]
  );
  await db.exec("commit");
  assert.equal(
    (
      await db.query(
        "select banner_card_id from public.user_profiles where user_id=$1",
        [player]
      )
    ).rows[0].banner_card_id,
    card
  );
  assert.equal(
    Number(
      (await db.query("select count(*) n from public.deleted_banner_checks"))
        .rows[0].n
    ),
    0
  );
  await db.query("delete from public.user_cards where user_id=$1", [player]);
  assert.equal(
    (
      await db.query(
        "select banner_card_id from public.user_profiles where user_id=$1",
        [player]
      )
    ).rows[0].banner_card_id,
    null
  );
  assert.equal(
    Number(
      (await db.query("select count(*) n from public.deleted_banner_checks"))
        .rows[0].n
    ),
    0
  );
});

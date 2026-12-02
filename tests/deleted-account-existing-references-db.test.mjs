import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

const deleted = "10000000-0000-4000-8000-0000000000d1";
const player = "10000000-0000-4000-8000-0000000000d2";
const card = "20000000-0000-4000-8000-0000000000d1";

test("a card once auctioned by a deleted account can still be destroyed, but new references stay refused", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values ($1,'{"pseudo":"Gone"}'),($2,'{"pseudo":"Player"}')`,
    [deleted, player]
  );
  await db.query(
    `insert into public.cards(id,source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values ($1,'guard-card','CARD','ANIME/MANGA','TEST','C','https://example.test/card.jpg','manual')`,
    [card]
  );
  const owned = await db.query(
    "insert into public.user_cards(user_id,card_id,rarity) values ($1,$2,'C'),($1,$2,'C') returning id",
    [player, card]
  );
  const [sold, spare] = owned.rows.map(r => r.id);
  const auction = await db.query(
    `insert into public.auctions(card_instance_id,seller_id,buyer_id,current_price,starting_price,duration_minutes,ends_at,status)
    values ($1,$2,$3,20,10,60,now()-interval '1 hour','sold') returning id`,
    [sold, deleted, player]
  );
  await db.query(
    "insert into public.account_deletion_log(user_id) values ($1)",
    [deleted]
  );

  // The guard keys on auth.uid(); act as the surviving player.
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    player
  ]);

  // ON DELETE SET NULL on auctions.card_instance_id must not trip the guard.
  await db.query("delete from public.user_cards where id=$1", [sold]);
  const after = await db.query(
    "select card_instance_id from public.auctions where id=$1",
    [auction.rows[0].id]
  );
  assert.equal(after.rows[0].card_instance_id, null);

  await assert.rejects(
    db.query(
      "update public.auctions set buyer_id=$1, card_instance_id=$2 where id=$3",
      [deleted, spare, auction.rows[0].id]
    ),
    /ACCOUNT_DELETED/
  );
  await assert.rejects(
    db.query(
      `insert into public.auctions(card_instance_id,seller_id,current_price,starting_price,duration_minutes,ends_at)
      values ($1,$2,10,10,60,now()+interval '1 hour')`,
      [spare, deleted]
    ),
    /ACCOUNT_DELETED/
  );
});

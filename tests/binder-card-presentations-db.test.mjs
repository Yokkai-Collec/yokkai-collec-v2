import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("binders display one owned personalized copy and keep missing cards plain", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const owner = randomUUID();
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"BinderEffects"}')`,
    [owner]
  );
  const {
    rows: [card]
  } =
    await db.query(`insert into public.cards(source_id,nom,categorie,franchise,rarete_base,image_url,source)
    values('binder-effects','Binder Effects','ANIME/MANGA','Binder Effects','LR','https://example.test/card.png','test') returning id`);
  const {
    rows: [copy]
  } = await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,is_evolved)
    values($1,$2,'LR',true) returning id`,
    [owner, card.id]
  );
  await db.query(
    `insert into public.card_cosmetic_purchases(user_id,cosmetic_id,quantity,price_paid)
    values($1,'infinity_lightning',1,2500)`,
    [owner]
  );
  await db.query(
    `insert into public.card_cosmetic_equipment(user_id,card_id,kind,cosmetic_id)
    values($1,$2,'finish','infinity_lightning')`,
    [owner, copy.id]
  );
  // A newer plain duplicate must not hide the customized copy.
  await db.query(
    `insert into public.user_cards(user_id,card_id,rarity,date_obtention)
    values($1,$2,'LR',now()+interval '1 day')`,
    [owner, card.id]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    owner
  ]);
  const {
    rows: [{ result }]
  } = await db.query(`select public.binder_card_presentation($1,$2) result`, [
    owner,
    card.id
  ]);
  assert.equal(result.instanceId, copy.id);
  assert.equal(result.isEvolved, true);
  assert.deepEqual(result.cosmetics, { finish: "infinity_lightning" });
  const {
    rows: [{ missing }]
  } = await db.query(`select public.binder_card_presentation($1,$2) missing`, [
    randomUUID(),
    card.id
  ]);
  assert.deepEqual(missing, {});
  await db.exec("set role authenticated");
  const {
    rows: [{ page }]
  } = await db.query(
    `select public.get_license_folder_cards(null,'',true,0,24) page`
  );
  assert.equal(
    page.items.find(item => item.id === card.id).cosmetics.finish,
    "infinity_lightning"
  );
  const {
    rows: [{ legacy }]
  } = await db.query(
    `select public.get_friend_panini_album_cards_page($1,'Binder Effects','', '',true,0,24,'') legacy`,
    [owner]
  );
  assert.equal(legacy.items[0].cosmetics.finish, "infinity_lightning");
  const {
    rows: [{ collection }]
  } = await db.query(`select public.get_friend_collection($1) collection`, [
    owner
  ]);
  assert.equal(
    collection.find(item => item.instanceId === copy.id).cosmetics.finish,
    "infinity_lightning"
  );
  await assert.rejects(
    db.query(`select public.binder_card_presentation($1,$2)`, [owner, card.id]),
    /permission denied/
  );
  await db.exec("reset role");

  // A full collection can contain tens of thousands of copies. Fail if the
  // bulk read ever reconstructs a profile card (and its Prestige) per copy.
  await db.exec(`
    create or replace function public.profile_card_json(c public.cards, uc public.user_cards)
    returns jsonb language plpgsql stable security definer set search_path='' as $$
    begin raise exception 'Unexpected per-copy profile lookup'; end;
    $$;
  `);
  const viewer = randomUUID();
  await db.query(
    `insert into auth.users(id,raw_user_meta_data) values($1,'{"pseudo":"CollectionVisitor"}')`,
    [viewer]
  );
  await db.query(
    "update public.user_profiles set is_public=true where user_id=$1",
    [owner]
  );
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
    viewer
  ]);
  await db.exec("set role authenticated");
  const readCollection = () =>
    db.query("select public.get_friend_collection($1) as cards", [owner]);
  const {
    rows: [{ cards }]
  } = await readCollection();
  assert.deepEqual(cards, collection);
  assert.equal(cards.length, 2);
  assert.deepEqual(cards[0].cosmetics, {});
  assert.equal(cards[1].instanceId, copy.id);
  assert.deepEqual(cards[1].cosmetics, { finish: "infinity_lightning" });
  assert.ok(cards.every(item => item.folderId === null));
  await db.exec("reset role");
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [owner]
  );
  await db.exec("set role authenticated");
  await assert.rejects(readCollection(), /PROFILE_PRIVATE/);
});

import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("long bans hide social profiles after 14 days without removing friendships", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const query = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0]?.v;
  const [viewer, target, mutual, incoming, outgoing, admin] = [
    1, 2, 3, 4, 5, 6
  ].map(i => `61000000-0000-4000-8000-00000000000${i}`);
  await db.exec(`alter table auth.users add column banned_until timestamptz,
    add column updated_at timestamptz, add column email text, add column created_at timestamptz default now();
    create table auth.sessions(user_id uuid);`);
  for (const [id, pseudo] of [
    [viewer, "Viewer"],
    [target, "Absent"],
    [mutual, "Mutual"],
    [incoming, "Incoming"],
    [outgoing, "Outgoing"],
    [admin, "AdminUser"]
  ]) {
    await query("insert into auth.users(id,raw_user_meta_data) values($1,$2)", [
      id,
      JSON.stringify({ pseudo })
    ]);
  }
  await query("insert into public.admin_users(user_id) values($1)", [admin]);
  await query(
    `insert into public.friendships(user_id,friend_id,status) values
    ($1,$2,'accepted'),($3,$1,'accepted'),($2,$3,'accepted'),
    ($4,$1,'pending'),($1,$5,'pending')`,
    [viewer, target, mutual, incoming, outgoing]
  );
  const request = await query(
    "select id v from public.friendships where user_id=$1 and friend_id=$2",
    [incoming, viewer]
  );
  async function as(id, sql, args = []) {
    await query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role authenticated");
    try {
      return await query(sql, args);
    } finally {
      await db.exec("reset role");
      await query("select set_config('request.jwt.claim.sub','',false)");
    }
  }
  const profile = id => as(viewer, "select public.get_profile($1) v", [id]);
  const friends = () => as(viewer, "select public.get_friendships() v");
  const search = () => as(viewer, "select public.search_users('Absent') v");
  const ban = enabled =>
    as(admin, "select public.admin_set_user_ban($1,$2)", [target, enabled]);
  await ban(true);
  await query(
    "update auth.users set banned_until='infinity' where id in ($1,$2)",
    [incoming, outgoing]
  );
  assert.equal((await profile(target)).id, target);
  assert.equal((await friends()).incoming.length, 1);
  assert.equal((await friends()).outgoing.length, 1);
  // One transaction keeps now() fixed at the exact boundary.
  await db.exec("begin");
  await db.exec(
    "update public.black_market_bans set banned_at=now()-interval '336 hours'"
  );
  assert.equal((await search()).length, 1);
  assert.equal((await friends()).friends.length, 2);
  assert.equal((await profile("Absent")).id, target);
  await db.exec(
    "update public.black_market_bans set banned_at=banned_at-interval '1 second'; commit"
  );
  assert.deepEqual(await search(), []);
  const lists = await friends();
  assert.deepEqual(
    lists.friends.map(p => p.id),
    [mutual]
  );
  assert.deepEqual(lists.incoming, []);
  assert.deepEqual(lists.outgoing, []);
  const page = await as(viewer, "select public.get_friendships_page(null,2) v");
  assert.deepEqual(
    page.items.map(row => row.friend.id),
    [mutual]
  );
  assert.equal(page.nextCursor, null);
  assert.deepEqual(
    (await profile(mutual)).friends.map(p => p.id),
    [viewer]
  );
  for (const [name, arg] of [
    ["get_profile", target],
    ["get_profile", "Absent"],
    ["get_public_profile", target],
    ["get_profile_details", target],
    ["get_profile_details_with_binders", "Absent"]
  ]) {
    await assert.rejects(
      as(viewer, `select public.${name}($1)`, [arg]),
      /PROFILE_NOT_FOUND/
    );
  }
  await assert.rejects(
    as(viewer, "select public.get_profile_featured_items($1)", [target]),
    /PROFILE_PRIVATE/
  );
  await assert.rejects(
    as(viewer, "select public.get_friend_collection($1)", [target]),
    /PROFILE_PRIVATE/
  );
  assert.deepEqual(
    await as(viewer, "select public.get_profile_active_auctions($1) v", [
      target
    ]),
    { items: [], nextCursor: null }
  );
  await assert.rejects(
    as(mutual, "select public.send_friend_request($1)", [incoming]),
    /ACTION_UNAVAILABLE/
  );
  await assert.rejects(
    as(viewer, "select public.respond_friend_request($1,true)", [request]),
    /ACTION_UNAVAILABLE/
  );
  await assert.rejects(
    as(viewer, "select public.is_long_banned($1)", [target]),
    { code: "42501" }
  );
  const players = await as(
    admin,
    "select public.admin_list_players('Absent') v"
  );
  assert.equal(players.players[0].isBanned, true);
  assert.equal(players.players[0].deletedAt, null);
  await ban(false);
  assert.equal((await profile(target)).id, target);
  assert.equal((await search()).length, 1);
  assert.equal((await friends()).friends.length, 2);
  await ban(true);
  assert.equal((await profile(target)).id, target);
  assert.equal((await friends()).friends.length, 2);
});

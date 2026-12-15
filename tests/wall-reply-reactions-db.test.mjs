import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("replies keep independent likes, emoji and visible users across pages, blocks, deletion and exports", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.exec(
    "alter table auth.users add column if not exists banned_until timestamptz; create table if not exists auth.identities(user_id uuid,provider text,created_at timestamptz,updated_at timestamptz)"
  );
  const id = n => "93700000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [owner, writer, viewer, post, other, parent, child] = [
    1, 2, 3, 10, 11, 20, 21
  ].map(id);
  const login = async who => {
    await db.exec("reset role;set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
      who
    ]);
  };
  const rpc = async (name, ...args) =>
    (
      await db.query(
        "select public." +
          name +
          "(" +
          args.map((_, i) => "$" + (i + 1)).join(",") +
          ") result",
        args
      )
    ).rows[0].result;
  const change = (kind, active = true, reply = child) =>
    rpc("set_wall_reply_reaction", post, reply, kind, active);
  const players = (kind = null, after = null) =>
    rpc("get_wall_reply_reaction_players", post, child, kind, after);
  for (const [i, user] of [owner, writer, viewer].entries()) {
    await db.query(
      "insert into auth.users(id,raw_user_meta_data) values($1,$2)",
      [user, JSON.stringify({ pseudo: "Reactor" + i })]
    );
    await db.query(
      "update public.user_profiles set is_public=true where user_id=$1",
      [user]
    );
  }
  await db.query(
    "insert into public.profile_wall_posts(id,user_id,body) values($1,$3,'A'),($2,$3,'B')",
    [post, other, owner]
  );
  await db.query(
    "insert into public.wall_post_replies(id,post_id,user_id,body,created_at) values($1,$2,$3,'Parent',now()-interval '1 hour')",
    [parent, post, writer]
  );
  await db.query(
    "insert into public.wall_post_replies(id,post_id,user_id,body,parent_reply_id) values($1,$2,$3,'Nested',$4)",
    [child, post, writer, parent]
  );
  await db.exec("set role anon");
  await assert.rejects(change("like"), /permission denied/);
  await assert.rejects(players(), /permission denied/);
  await login(viewer);
  await assert.rejects(
    db.exec("select * from public.wall_reply_reactions"),
    /permission denied/
  );
  await assert.rejects(rpc("wall_reply_feedback", child), /permission denied/);
  await assert.rejects(
    rpc("set_wall_reply_reaction", other, child, "fire", true),
    /WALL_REPLY_UNAVAILABLE/
  );
  await assert.rejects(
    rpc("get_wall_reply_reaction_players", other, child),
    /WALL_REPLY_UNAVAILABLE/
  );
  assert.deepEqual((await change("point-laugh")).reactions, [
    { emoji: "point-laugh", count: 1, reactedByMe: true }
  ]);
  assert.equal((await players("point-laugh")).items[0].id, viewer);
  assert.deepEqual((await change("point-laugh", false)).reactions, []);
  await assert.rejects(change("unknown"), /WALL_REACTION_INVALID/);
  await assert.rejects(change("fire", null), /WALL_REACTION_INVALID/);
  assert.equal((await change("like")).likes, 1);
  assert.equal((await change("like")).likes, 1);
  assert.equal((await change("like", false)).likes, 0);
  await change("like");
  await change("fire");
  const heart = await change("heart");
  assert.equal(heart.likedByMe, true);
  assert.equal(heart.reactions.length, 2);
  assert.equal((await change("heart", false)).reactions.length, 1);
  for (const kind of [
    "smile",
    "party",
    "wow",
    "clap",
    "heart",
    "diamond",
    "trophy"
  ])
    await change(kind);
  assert.equal((await change("fire")).reactions.length, 8);
  await assert.rejects(change("eyes"), /WALL_REACTION_LIMIT/);
  await login(owner);
  assert.equal(
    (await change("fire")).reactions.find(x => x.emoji === "fire").count,
    2
  );
  assert.deepEqual(
    (await players("like")).items.map(x => x.id),
    [viewer]
  );
  assert.deepEqual(
    (await players("fire", owner)).items.map(x => x.id),
    [viewer]
  );
  const page = (await rpc("get_wall_posts_activity", [post]))[post];
  assert.equal(page.likes, 0);
  assert.deepEqual(page.reactions, []);
  assert.equal(page.items.find(x => x.id === parent).feedback.likes, 0);
  assert.equal(page.items.find(x => x.id === child).feedback.likes, 1);
  assert.equal(page.items.find(x => x.id === child).feedback.likedByMe, false);
  await change("like", true, parent);
  await db.exec("reset role");
  await db.query(
    "insert into public.wall_post_replies(id,post_id,user_id,body,created_at) select gen_random_uuid(),$1,$2,'older',now()-interval '20 minutes' from generate_series(1,10)",
    [post, owner]
  );
  await login(owner);
  const history = await rpc("get_wall_post_activity", post);
  assert.equal(history.threadContext[0].feedback.likedByMe, true);
  const older = await rpc(
    "get_wall_post_activity",
    post,
    history.next.at,
    history.next.id
  );
  assert.equal(older.items.find(x => x.id === parent).feedback.likes, 1);
  await db.exec("reset role");
  await db.query(
    "insert into public.user_blocks(blocker_id,blocked_id) values($1,$2)",
    [writer, viewer]
  );
  await login(viewer);
  await assert.rejects(change("like"), /WALL_REPLY_UNAVAILABLE/);
  await assert.rejects(players(), /WALL_REPLY_UNAVAILABLE/);
  await db.exec("reset role;delete from public.user_blocks");
  await db.query(
    "update public.user_profiles set is_public=false where user_id=$1",
    [viewer]
  );
  await login(owner);
  assert.deepEqual((await players("like")).items, []);
  assert.equal(
    (await rpc("get_wall_post_activity", post)).items.find(x => x.id === child)
      .feedback.likes,
    0
  );
  await db.exec("reset role;set role service_role");
  await rpc("reserve_data_export", viewer, other);
  const exported = await rpc("build_data_export", viewer, other);
  assert.equal(exported.wall_reply_reactions.length, 9);
  assert.ok(exported.wall_reply_reactions.every(x => x.reply_id === child));
  await db.exec("reset role");
  await db.query(
    "insert into public.account_deletion_log(user_id) values($1)",
    [viewer]
  );
  assert.equal(
    (
      await db.query(
        "select * from public.wall_reply_reactions where user_id=$1",
        [viewer]
      )
    ).rows.length,
    0
  );
  await db.query("delete from public.wall_post_replies where id=$1", [child]);
  assert.equal(
    (
      await db.query(
        "select * from public.wall_reply_reactions where reply_id=$1",
        [child]
      )
    ).rows.length,
    0
  );
  await login(owner);
  await assert.rejects(change("like"), /WALL_REPLY_UNAVAILABLE/);
});

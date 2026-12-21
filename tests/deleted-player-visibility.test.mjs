import test from "node:test";
import assert from "node:assert/strict";
import { replayMigrations } from "../scripts/replay-migrations.mjs";

test("self-deletion hides the player, preserves admin evidence and permits Auth cleanup without loyalty grants", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  const admin = "10000000-0000-4000-8000-000000000001",
    victim = "10000000-0000-4000-8000-000000000002",
    viewer = "10000000-0000-4000-8000-000000000003";
  await db.exec(`alter table auth.users add column banned_until timestamptz, add column email text,add column created_at timestamptz default now(),add column updated_at timestamptz;
    create table auth.sessions(user_id uuid);`);
  const query = async (sql, args = []) =>
    (await db.query(sql, args)).rows[0]?.v;
  for (const [id, pseudo] of [
    [admin, "Boss"],
    [victim, "FormerName"],
    [viewer, "OtherUser"]
  ])
    await query(
      "insert into auth.users(id,raw_user_meta_data,email)values($1,$2,$3)",
      [id, JSON.stringify({ pseudo }), pseudo + "@example.test"]
    );
  await query("insert into public.admin_users(user_id) values($1)", [admin]);
  await query(
    "insert into public.friendships(user_id,friend_id,status)values($1,$2,'accepted')",
    [viewer, victim]
  );
  await query(
    "insert into public.billing_accounts(user_id,scope) values($1,'test:acct_fixture:price_fixture')",
    [victim]
  );
  const as = async (role, id, sql, args = []) => {
    await query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    await db.exec("set role " + role);
    try {
      return await query(sql, args);
    } finally {
      await db.exec("reset role");
      await query("select set_config('request.jwt.claim.sub','',false)");
    }
  };
  const search = () =>
    as("authenticated", viewer, "select public.search_users('FormerName') v");
  const list = q =>
    as("authenticated", admin, "select public.admin_list_players($1) v", [q]);
  const details = () =>
    as("authenticated", admin, "select public.admin_get_player($1) v", [
      victim
    ]);
  assert.equal((await search()).length, 1);
  await query("update auth.users set banned_until='infinity' where id=$1", [
    victim
  ]);
  await as(
    "service_role",
    "",
    "select public.begin_self_requested_account_deletion($1)",
    [victim]
  );
  assert.deepEqual(await search(), []);
  assert.deepEqual(
    (await as("authenticated", viewer, "select public.get_friendships() v"))
      .friends,
    []
  );
  assert.deepEqual(
    (
      await as(
        "authenticated",
        viewer,
        "select public.get_friendships_page(null,100) v"
      )
    ).items,
    []
  );
  for (const [rpc, arg] of [
    ["get_profile", victim],
    ["get_profile", "FormerName"],
    ["get_public_profile", victim]
  ])
    await assert.rejects(
      as("authenticated", viewer, `select public.${rpc}($1)`, [arg]),
      /PROFILE_NOT_FOUND/
    );
  await assert.rejects(
    as("authenticated", viewer, "select public.admin_list_players('')"),
    /ADMIN_REQUIRED/
  );
  await assert.rejects(
    as("authenticated", viewer, "select public.admin_get_player($1)", [victim]),
    /ADMIN_REQUIRED/
  );
  assert.equal((await list("FormerName")).total, 1);
  assert.equal(
    await query(
      "select (banned_until='infinity') v from auth.users where id=$1",
      [victim]
    ),
    true
  );
  await as("service_role", "", "select public.prepare_account_deletion($1)", [
    victim
  ]);
  assert.equal(
    await query(
      "select (isfinite(banned_until) and banned_until>now()) v from auth.users where id=$1",
      [victim]
    ),
    true
  );
  await db.exec(`do $$ begin if not exists(select from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin; end if; end $$;
    grant usage on schema auth to supabase_auth_admin;
    grant select,delete on auth.users to supabase_auth_admin;`);
  assert.equal(
    await query(
      "select has_table_privilege('supabase_auth_admin','public.pro_loyalty_periods','update') v"
    ),
    false
  );
  await as("supabase_auth_admin", "", "delete from auth.users where id=$1", [
    victim
  ]);
  assert.equal(
    await query(
      "select count(*)::int v from public.billing_accounts where user_id=$1",
      [victim]
    ),
    0
  );
  const archived = await details();
  assert.ok(archived.deletedAt);
  assert.equal(archived.pseudo, "FormerName");
  assert.equal(archived.cards, undefined);
  assert.equal(
    (await list("FormerName")).players[0].deletedAt,
    archived.deletedAt
  );
  assert.equal((await list("OtherUser")).players[0].deletedAt, null);
  await query(
    "update public.anticheat_deleted_accounts set identity_expires_at=now()-interval '1 minute' where user_id=$1",
    [victim]
  );
  assert.equal((await list("FormerName")).total, 0);
  assert.equal((await list(victim)).players[0].pseudo, null);
  assert.equal((await details()).email, null);
});

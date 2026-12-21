import assert from "node:assert/strict";
import test from "node:test";
import { replayMigrations } from "../scripts/replay-migrations.mjs";
import { resumeDeletion } from "../scripts/resume-account-deletion.mjs";
import { deleteAccount } from "../lib/server/account-deletion-core.mjs";

const id = "11000000-0000-4000-8000-000000000001";
const other = "11000000-0000-4000-8000-000000000002";

test("only service_role can resume an old self-request after interruption, exactly once", async t => {
  const { db } = await replayMigrations();
  t.after(() => db.close());
  await db.exec(
    "alter table auth.users add column banned_until timestamptz,add column email text"
  );
  await db.query(
    `insert into auth.users(id,raw_user_meta_data,email) values
 ($1,'{"pseudo":"ResumeMe"}','resume@example.test'),($2,'{"pseudo":"KeepMe"}','keep@example.test')`,
    [id, other]
  );
  for (const role of ["anon", "authenticated"]) {
    const access = await db.query(
      "select has_function_privilege($1,'public.pending_self_deletion(uuid)','execute') as allowed",
      [role]
    );
    assert.equal(access.rows[0].allowed, false);
  }
  let attempts = 0;
  const admin = {
    rpc: async (name, { p_user_id }) => {
      await db.exec("set role service_role");
      try {
        const { rows } = await db.query(`select public.${name}($1) as value`, [
          p_user_id
        ]);
        const v = rows[0].value;
        return { data: v instanceof Date ? v.toISOString() : v, error: null };
      } finally {
        await db.exec("reset role");
      }
    },
    auth: {
      admin: {
        deleteUser: async (uid, soft) => {
          assert.equal(uid, id);
          assert.equal(soft, false);
          if (++attempts === 1) throw Error("PROVIDER_PRIVATE");
          await db.query("delete from auth.users where id=$1", [uid]);
          return { error: null };
        },
        getUserById: async uid => ({
          error: (
            await db.query("select id from auth.users where id=$1", [uid])
          ).rows.length
            ? null
            : { code: "user_not_found" }
        })
      }
    }
  };
  const yes = () => true;
  assert.equal(await resumeDeletion(admin, id, yes), "NO_ELIGIBLE_REQUEST");
  await admin.rpc("begin_self_requested_account_deletion", { p_user_id: id });
  await assert.rejects(
    deleteAccount(id, admin),
    /ACCOUNT_DELETION_AUTH_FAILED/
  );
  assert.equal(await resumeDeletion(admin, id, yes), "NO_ELIGIBLE_REQUEST");
  await admin.rpc("begin_account_deletion", { p_user_id: other });
  await db.exec(
    "update public.account_deletion_log set deleted_at=now()-interval '1 hour'"
  );
  assert.equal(await resumeDeletion(admin, other, yes), "NO_ELIGIBLE_REQUEST");
  assert.equal(await resumeDeletion(admin, id), "DRY_RUN_ELIGIBLE");
  await assert.rejects(
    resumeDeletion(admin, id, () => false),
    /REFUSED/
  );
  await assert.rejects(
    resumeDeletion(admin, id, async () => {
      await db.query(
        "update public.account_deletion_log set deleted_at=deleted_at-interval '1 minute' where user_id=$1",
        [id]
      );
      return true;
    }),
    /REQUEST_CHANGED/
  );
  assert.equal(attempts, 1);
  assert.equal(await resumeDeletion(admin, id, yes), "REMOVAL_VERIFIED");
  assert.equal(await resumeDeletion(admin, id, yes), "NO_ELIGIBLE_REQUEST");
  assert.equal(attempts, 2);
  assert.deepEqual((await db.query("select id from auth.users")).rows, [
    { id: other }
  ]);
});

test("lost Auth response requires evidence of removal and logs only safe fields", async t => {
  const log = t.mock.method(console, "error", () => {});
  let calls = 0;
  const admin = {
    rpc: async () => ({ data: [] }),
    auth: {
      admin: {
        deleteUser: async () => {
          calls++;
          return { error: { status: 503, code: "PRIVATE", message: id } };
        },
        getUserById: async () => ({ error: { code: "unexpected_failure" } })
      }
    }
  };
  await assert.rejects(
    deleteAccount(id, admin),
    /ACCOUNT_DELETION_AUTH_FAILED/
  );
  assert.deepEqual(log.mock.calls[0].arguments, [
    "account_deletion_failed",
    { stage: "AUTH", status: 503, code: undefined }
  ]);
  admin.auth.admin.getUserById = async () => ({
    error: { code: "user_not_found" }
  });
  await deleteAccount(id, admin);
  assert.equal(calls, 2);
});

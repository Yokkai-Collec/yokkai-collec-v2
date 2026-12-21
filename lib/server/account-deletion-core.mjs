// Only internal stages and allowlisted diagnostics can reach server logs.
async function step(stage, operation) {
  try {
    return await operation();
  } catch (error) {
    const status =
      Number.isInteger(error?.status) &&
      error.status >= 400 &&
      error.status <= 599
        ? error.status
        : undefined;
    const code = [
      "23503",
      "23505",
      "42501",
      "P0001",
      "57014",
      "unexpected_failure",
      "not_admin",
      "over_request_rate_limit",
      "ETIMEDOUT",
      "ECONNRESET"
    ].find(value => value === error?.code);
    console.error("account_deletion_failed", { stage, status, code });
    throw new Error("ACCOUNT_DELETION_" + stage + "_FAILED");
  }
}

/** @param {string} userId @param {import("@supabase/supabase-js").SupabaseClient} admin
 * @param {(() => Promise<void>) | undefined} cancelBilling */
export async function deleteAccount(userId, admin, cancelBilling) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      userId
    )
  )
    throw new Error("INVALID_ACCOUNT");
  await step("START", async () => {
    const { error } = await admin.rpc("begin_account_deletion", {
      p_user_id: userId
    });
    if (error) throw error;
  });
  const prepare = async allowBilling =>
    step("PREPARATION", async () => {
      const result = await admin.rpc("prepare_account_deletion", {
        p_user_id: userId
      });
      if (
        result.error &&
        !(
          allowBilling &&
          result.error.message === "BILLING_CANCELLATION_REQUIRED"
        )
      )
        throw result.error;
      return result;
    });
  let prepared = await prepare(true);
  if (prepared.error) {
    if (!cancelBilling) {
      console.error("account_deletion_failed", { stage: "BILLING_REQUIRED" });
      throw new Error("ACCOUNT_DELETION_BILLING_REQUIRED");
    }
    await step("BILLING", cancelBilling);
    prepared = await prepare(false);
  }
  const objects = prepared.data;
  if (
    !Array.isArray(objects) ||
    objects.some(
      o =>
        !o ||
        !["avatars", "profile-wall-media"].includes(o.bucket) ||
        typeof o.name !== "string" ||
        !o.name.startsWith(`${userId}/`) ||
        o.name.split("/").some(segment => segment === "." || segment === "..")
    )
  ) {
    console.error("account_deletion_failed", { stage: "STORAGE_MANIFEST" });
    throw new Error("ACCOUNT_DELETION_STORAGE_MANIFEST_INVALID");
  }
  for (const bucket of ["avatars", "profile-wall-media"]) {
    const names = objects.filter(o => o.bucket === bucket).map(o => o.name);
    for (let i = 0; i < names.length; i += 100) {
      await step("STORAGE", async () => {
        const { error } = await admin.storage
          .from(bucket)
          .remove(names.slice(i, i + 100));
        if (error) throw error;
      });
    }
  }
  // Hard deletion removes email, identities and sessions through Auth's own API.
  await step("AUTH", async () => {
    try {
      const { error } = await admin.auth.admin.deleteUser(userId, false);
      if (error && error.code !== "user_not_found") throw error;
    } catch (failure) {
      // A lost response can follow a committed deletion. Never repeat the DELETE.
      const check = await admin.auth.admin
        .getUserById?.(userId)
        .catch(() => null);
      if (check?.error?.code !== "user_not_found") throw failure;
      console.info("account_deletion_verified_after_auth_error");
    }
  });
}

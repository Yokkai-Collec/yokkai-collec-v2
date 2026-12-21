import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { deleteAccount } from "../lib/server/account-deletion-core.mjs";
import { cancelRestoredAccountBilling } from "./reapply-account-deletions.mjs";

async function pending(admin, id) {
  const { data, error } = await admin.rpc("pending_self_deletion", {
    p_user_id: id
  });
  if (error) throw Error("CHECK_FAILED");
  if (
    data !== null &&
    (typeof data !== "string" || !Number.isFinite(Date.parse(data)))
  )
    throw Error("INVALID_RESPONSE");
  return data;
}

export async function resumeDeletion(admin, id, confirm) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    throw Error("INVALID_ID");
  const stamp = await pending(admin, id);
  if (!stamp) return "NO_ELIGIBLE_REQUEST";
  if (!confirm) return "DRY_RUN_ELIGIBLE";
  if (!(await confirm(stamp))) throw Error("REFUSED");
  if ((await pending(admin, id)) !== stamp) throw Error("REQUEST_CHANGED");
  await deleteAccount(id, admin, () => cancelRestoredAccountBilling(id, admin));
  try {
    const result = await admin.auth.admin.getUserById(id);
    if (result.error?.code !== "user_not_found")
      throw Error("REMOVAL_NOT_VERIFIED");
  } catch {
    console.error("account_deletion_failed", { stage: "AUTH_VERIFICATION" });
    throw Error("REMOVAL_NOT_VERIFIED");
  }
  return "REMOVAL_VERIFIED";
}

async function main() {
  const [id, flag, ...extra] = process.argv.slice(2);
  if (!id || extra.length || (flag !== undefined && flag !== "--apply"))
    throw Error("USAGE");
  const target = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (
    !key ||
    target.protocol !== "https:" ||
    target.href !== target.origin + "/"
  )
    throw Error("CONFIG");
  const admin = createClient(target.origin, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
  console.log("Project", target.origin);
  const confirm = async stamp => {
    if (!process.stdin.isTTY || !process.stdout.isTTY) return false;
    const rl = createInterface({
      input: process.stdin,
      output: process.stdout
    });
    try {
      const expected = `RESUME ${target.host} ${id}`;
      return (
        (await rl.question(
          `Self-request from ${stamp}. Permanent deletion including billing cancellation if required. Type ${expected}: `
        )) === expected
      );
    } finally {
      rl.close();
    }
  };
  console.log(
    await resumeDeletion(admin, id, flag === "--apply" ? confirm : undefined)
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch(() => {
    console.error(
      "Deletion recovery refused or incomplete. Check the target, service credentials and deletion stage before retrying."
    );
    process.exitCode = 1;
  });
}

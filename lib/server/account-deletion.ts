import "server-only";
import { deleteAccount as deleteAccountCore } from "./account-deletion-core.mjs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getVerifiedUser } from "@/lib/auth/session";
import { getSupabaseConfig } from "@/utils/supabase/config";

function serviceClient() {
  const key =
    process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) {
    console.error("account_deletion_failed", { stage: "CONFIG" });
    throw new Error("ACCOUNT_DELETION_NOT_CONFIGURED");
  }
  return createClient(getSupabaseConfig().url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  });
}

// Trusted server/restoration caller only. No Server Action or public route is
// exposed here; the confirmation UI will authenticate and derive the UUID.
export async function deleteAccount(
  userId: string,
  client?: SupabaseClient,
  selfRequested = false
) {
  const admin = client ?? serviceClient();
  if (selfRequested) {
    try {
      const { error } = await admin.rpc(
        "begin_self_requested_account_deletion",
        {
          p_user_id: userId
        }
      );
      if (error) throw error;
    } catch {
      console.error("account_deletion_failed", { stage: "SELF_REQUEST" });
      throw new Error("ACCOUNT_DELETION_START_FAILED");
    }
  }
  return deleteAccountCore(userId, admin, async () => {
    const { cancelDeletedAccountBilling } =
      await import("@/lib/billing/deletion");
    await cancelDeletedAccountBilling(userId);
    const { cancelLinkedWhopAccount } =
      await import("@/lib/billing/whop-live.mjs");
    await cancelLinkedWhopAccount(userId, admin);
  });
}

export async function deleteCurrentAccount() {
  const user = await getVerifiedUser();
  if (!user) throw new Error("AUTH_REQUIRED");
  await deleteAccount(user.id);
}

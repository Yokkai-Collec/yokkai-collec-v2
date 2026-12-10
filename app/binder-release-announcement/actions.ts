"use server";

import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import {
  BINDER_RELEASE_ID,
  BINDER_RELEASE_METADATA_KEY
} from "@/lib/ui/binder-release-announcement";

export async function acknowledgeBinderRelease() {
  const client = createClient(await cookies());
  const {
    data: { user }
  } = await client.auth.getUser();
  if (
    !user ||
    user.user_metadata?.[BINDER_RELEASE_METADATA_KEY] === BINDER_RELEASE_ID
  )
    return;
  await client.auth.updateUser({
    data: { [BINDER_RELEASE_METADATA_KEY]: BINDER_RELEASE_ID }
  });
}

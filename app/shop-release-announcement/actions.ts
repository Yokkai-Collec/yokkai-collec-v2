"use server";

import { cookies } from "next/headers";
import {
  SHOP_RELEASE_ID,
  SHOP_RELEASE_METADATA_KEY
} from "@/lib/ui/shop-release-announcement";
import { createClient } from "@/utils/supabase/server";

export async function acknowledgeShopRelease() {
  const client = createClient(await cookies());
  const {
    data: { user }
  } = await client.auth.getUser();
  if (
    !user ||
    user.user_metadata?.[SHOP_RELEASE_METADATA_KEY] === SHOP_RELEASE_ID
  )
    return;

  await client.auth.updateUser({
    data: { [SHOP_RELEASE_METADATA_KEY]: SHOP_RELEASE_ID }
  });
}

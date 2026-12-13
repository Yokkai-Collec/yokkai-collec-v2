"use server";

import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import {
  MARKET_RELEASE_ID,
  MARKET_RELEASE_METADATA_KEY
} from "@/lib/ui/market-release-announcement";

export async function acknowledgeMarketRelease() {
  const client = createClient(await cookies());
  const {
    data: { user }
  } = await client.auth.getUser();
  if (
    !user ||
    user.user_metadata?.[MARKET_RELEASE_METADATA_KEY] === MARKET_RELEASE_ID
  )
    return;
  await client.auth.updateUser({
    data: { [MARKET_RELEASE_METADATA_KEY]: MARKET_RELEASE_ID }
  });
}

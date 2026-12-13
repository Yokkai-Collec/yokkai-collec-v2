import { MarketReleaseNotice } from "@/components/market-release-announcement";
import { getCurrentUser, getVerifiedUser } from "@/lib/auth/session";
import {
  MARKET_RELEASE_ID,
  MARKET_RELEASE_METADATA_KEY
} from "@/lib/ui/market-release-announcement";

export async function MarketReleaseAnnouncementGate() {
  const session = await getCurrentUser();
  if (!session) return null;
  const user =
    session.user_metadata?.[MARKET_RELEASE_METADATA_KEY] === MARKET_RELEASE_ID
      ? session
      : await getVerifiedUser();
  if (!user) return null;
  return (
    <MarketReleaseNotice
      key={user.id}
      userId={user.id}
      enabled={
        user.user_metadata?.[MARKET_RELEASE_METADATA_KEY] !== MARKET_RELEASE_ID
      }
    />
  );
}

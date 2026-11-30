import { ShopReleaseNotice } from "@/components/shop-release-announcement";
import { getCurrentUser, getVerifiedUser } from "@/lib/auth/session";
import {
  SHOP_RELEASE_ID,
  SHOP_RELEASE_METADATA_KEY
} from "@/lib/ui/shop-release-announcement";

export async function ShopReleaseAnnouncementGate() {
  const session = await getCurrentUser();
  if (!session) return null;

  const user =
    session.user_metadata?.[SHOP_RELEASE_METADATA_KEY] === SHOP_RELEASE_ID
      ? session
      : await getVerifiedUser();
  if (!user) return null;

  return (
    <ShopReleaseNotice
      key={user.id}
      enabled={
        user.user_metadata?.[SHOP_RELEASE_METADATA_KEY] !== SHOP_RELEASE_ID
      }
      userId={user.id}
    />
  );
}

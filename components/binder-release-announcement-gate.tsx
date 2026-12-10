import { BinderReleaseNotice } from "@/components/binder-release-announcement";
import { getCurrentUser, getVerifiedUser } from "@/lib/auth/session";
import {
  BINDER_RELEASE_ID,
  BINDER_RELEASE_METADATA_KEY
} from "@/lib/ui/binder-release-announcement";

export async function BinderReleaseAnnouncementGate() {
  const session = await getCurrentUser();
  if (!session) return null;
  const user =
    session.user_metadata?.[BINDER_RELEASE_METADATA_KEY] === BINDER_RELEASE_ID
      ? session
      : await getVerifiedUser();
  if (!user) return null;
  return (
    <BinderReleaseNotice
      key={user.id}
      userId={user.id}
      enabled={
        user.user_metadata?.[BINDER_RELEASE_METADATA_KEY] !== BINDER_RELEASE_ID
      }
    />
  );
}

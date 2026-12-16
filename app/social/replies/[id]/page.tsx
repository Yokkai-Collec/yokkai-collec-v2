import Link from "next/link";
import { cookies } from "next/headers";
import { getTranslations } from "next-intl/server";
import { ProfileWall } from "@/components/profile-wall";
import { createClient } from "@/utils/supabase/server";
import type { FriendFeedPost } from "@/lib/data/friend-feed";
import type { WallActivity } from "@/lib/data/wall-interactions";
import { wallReplyThread } from "@/lib/ui/wall-reply-thread";

type Destination = {
  post: FriendFeedPost & { isMe: boolean };
  replyId: string | null;
  activity: WallActivity;
};

export default async function ReplyPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getTranslations();
  const client = createClient(await cookies());
  const { data, error } = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(
    id
  )
    ? await client.rpc("get_social_reply", { p_notification_id: id })
    : { data: null, error: null };
  const destination = data as Destination | null;
  const post = destination?.post;
  return (
    <section
      className="yk-social-stack yk-social-feed"
      aria-label={t("profileUi.conversation")}
    >
      <Link href="/social" className="text-sm text-ink-2 hover:underline">
        ← {t("socialUi.backToSocialFeed")}
      </Link>
      {post && destination ? (
        <div className="yk-social-feed-post">
          <ProfileWall
            key={destination.replyId ?? post.id}
            feedPost={{
              ...post,
              mediaPath: null,
              profileStyle: post.author.profileStyle ?? undefined
            }}
            ownerId={post.author.id}
            pseudo={post.author.name}
            avatarUrl={post.author.avatarUrl}
            isMe={post.isMe}
            isPublic={!!destination.activity.publicReplyNotice}
            canRead
            active
            canInteract
            focusedReplyId={destination.replyId ?? undefined}
            initialActivity={{
              ...destination.activity,
              thread: wallReplyThread(destination.activity)
            }}
          />
        </div>
      ) : (
        <div className="yk-profile-notice" role={error ? "alert" : "status"}>
          <p>
            {error
              ? t("homeFriendFeed.postNavigation.failed")
              : t("socialUi.replyUnavailable")}
          </p>
          {error && (
            <a
              className="underline"
              href={`/social/replies/${encodeURIComponent(id)}`}
            >
              {t("homeFriendFeed.postNavigation.retry")}
            </a>
          )}
        </div>
      )}
    </section>
  );
}

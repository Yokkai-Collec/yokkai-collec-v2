"use client";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui";
import { ExpandableImage } from "@/components/expandable-image";
import { WallMentionText } from "@/components/wall-mentions";
import { PlayerModeration } from "@/components/player-moderation";
import type { WallReply } from "@/lib/data/wall-interactions";
export function WallReplyContent({
  reply,
  parent,
  showExcerpt,
  highlighted,
  busy,
  onRemove
}: {
  reply: WallReply;
  parent?: WallReply;
  showExcerpt: boolean;
  highlighted: boolean;
  busy: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations();
  const fmt = useFormatter();
  return (
    <>
      {" "}
      <header>
        <Link href={`/profile/${encodeURIComponent(reply.author.id)}?tab=wall`}>
          {reply.author.name}
        </Link>
        <time dateTime={reply.createdAt}>
          {fmt.dateTime(new Date(reply.createdAt), {
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
          })}
        </time>
        {highlighted && (
          <span className="sr-only">
            {t("profileUi.replyFromNotification")}
          </span>
        )}
        <details className="yk-wall-post-menu">
          <summary
            aria-label={t("profileUi.playerActions", {
              name: reply.author.name
            })}
          >
            ⋯
          </summary>
          <div className="yk-wall-post-menu-items">
            {!reply.isMe && (
              <PlayerModeration
                userId={reply.author.id}
                pseudo={reply.author.name}
                contextType="wall_reply"
                contextId={reply.id}
              />
            )}
            {(reply.isMe || reply.canDelete) && (
              <Button
                variant="danger"
                type="button"
                disabled={busy}
                onClick={onRemove}
              >
                {t("profileUi.deleteReply")}
              </Button>
            )}
          </div>
        </details>
      </header>
      {reply.parentId &&
        (parent ? (
          <button
            className="yk-reply-parent-link"
            type="button"
            onClick={() => {
              const node = document.getElementById(`wall-reply-${parent.id}`);
              node?.scrollIntoView({ block: "center" });
              node?.focus({ preventScroll: true });
            }}
          >
            <span className="yk-reply-parent-label">
              {t("profileUi.replyingTo", {
                name: parent.author.name
              })}
            </span>
            {showExcerpt && parent.text && (
              <span className="yk-parent-excerpt">{parent.text}</span>
            )}
          </button>
        ) : (
          <p className="yk-reply-parent-label">
            {t("profileUi.replyParentUnavailable")}
          </p>
        ))}
      {reply.text && (
        <p>
          <WallMentionText text={reply.text} />
        </p>
      )}
      {(reply.hasMedia || reply.gifUrl) && (
        <ExpandableImage
          className="yk-reply-media"
          src={
            reply.hasMedia
              ? (reply.previewUrl ??
                `/api/profile-wall/reply-media/${encodeURIComponent(reply.id)}`)
              : reply.gifUrl!
          }
          alt={
            reply.hasMedia
              ? t("profileUi.imageAttachedToReply")
              : t("profileUi.gifattachedToReply")
          }
        />
      )}
    </>
  );
}

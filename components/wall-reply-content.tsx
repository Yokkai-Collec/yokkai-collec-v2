"use client";
import { useFormatter, useTranslations } from "next-intl";
import Link from "next/link";
import { Button } from "@/components/ui";
import { ExpandableImage } from "@/components/expandable-image";
import { WallMentionText } from "@/components/wall-mentions";
import { MemberStar } from "@/components/loyalty";
import { PlayerModeration } from "@/components/player-moderation";
import {
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
  type ReactNode
} from "react";
import { useWallReactions } from "@/components/use-wall-reactions";
import { EmojiReactionPicker } from "@/components/emoji-reaction-picker";
import type {
  WallReply,
  WallActivity,
  WallInteractions
} from "@/lib/data/wall-interactions";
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
        <span className="yk-reply-author">
          <Link
            href={`/profile/${encodeURIComponent(reply.author.id)}?tab=wall`}
          >
            {reply.author.name}
          </Link>
          {reply.proBadge && (
            <MemberStar
              name={reply.author.name}
              age={reply.proBadge.proMonths}
              streak={reply.proBadge.proStreak}
              badgeMonth={reply.proBadge.proBadgeMonth}
              badgeOverride={reply.proBadge.proBadgeOverride}
            />
          )}
        </span>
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

export function WallReplyActions({
  postId,
  reply,
  adapter,
  busy,
  onUpdate,
  children
}: {
  postId: string;
  reply: WallReply;
  adapter: WallInteractions;
  busy: boolean;
  onUpdate: Dispatch<SetStateAction<WallActivity | null>>;
  children: ReactNode;
}) {
  const t = useTranslations("profileUi");
  const fmt = useFormatter();
  const feedback = reply.feedback ?? {
    likes: 0,
    likedByMe: false,
    reactions: []
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const disabled = busy || saving || !adapter.reactToReply;
  async function change(kind: string) {
    if (disabled || lock.current || !adapter.reactToReply) return;
    const mine =
      kind === "like"
        ? feedback.likedByMe
        : feedback.reactions?.some(x => x.emoji === kind && x.reactedByMe);
    lock.current = true;
    setSaving(true);
    setError("");
    try {
      const updated = await adapter.reactToReply(postId, reply.id, kind, !mine);
      const patch = (item: WallReply) =>
        item.id === reply.id ? { ...item, feedback: updated } : item;
      onUpdate(
        current =>
          current && {
            ...current,
            items: current.items.map(patch),
            threadContext: current.threadContext?.map(patch),
            thread: current.thread?.map(row => ({
              ...row,
              reply: patch(row.reply),
              parent: row.parent && patch(row.parent)
            }))
          }
      );
    } catch (e) {
      setError(
        t(
          e instanceof Error && e.message === "WALL_REACTION_LIMIT"
            ? "replyReactionLimit"
            : "replyReactionFailed"
        )
      );
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  const reactions = useWallReactions(
    postId,
    feedback,
    disabled,
    kind => void change(kind),
    reply.id
  );
  return (
    <>
      <div className="yk-reply-actions">
        {children}
        <button
          className="yk-reply-like"
          type="button"
          disabled={disabled}
          {...reactions.previewProps("like", feedback.likes)}
          aria-pressed={feedback.likedByMe}
          aria-label={t("replyLikeCount", { count: feedback.likes })}
          onClick={() => void change("like")}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill={feedback.likedByMe ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          >
            <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
          </svg>
          {feedback.likes > 0 ? (
            <span>{fmt.number(feedback.likes, { notation: "compact" })}</span>
          ) : (
            <span className="yk-reply-like-label">{t("like")}</span>
          )}
        </button>
        <EmojiReactionPicker
          mode="reply"
          disabled={disabled}
          selected={
            feedback.reactions?.filter(x => x.reactedByMe).map(x => x.emoji) ??
            []
          }
          onSelect={kind => void change(kind)}
        />
      </div>
      {reactions.chips()}
      {reactions.overlays}
      {error && (
        <p role="alert" className="yk-post-error">
          {error}
        </p>
      )}
    </>
  );
}

"use client";
import { gameErrorKey } from "@/i18n/game-messages";
import { useTranslations, useFormatter } from "next-intl";
/* eslint-disable @next/next/no-img-element -- authenticated private media and animated GIFs. */

import Link from "next/link";
import {
  lazy,
  Suspense,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState
} from "react";
import { Avatar, Button, Modal } from "@/components/ui";
import { EmojiReactionPicker } from "@/components/emoji-reaction-picker";
import { ExpandableImage } from "@/components/expandable-image";
import { GifPicker } from "@/components/gif-picker";
import {
  WallMentionText,
  WallMentionTextarea
} from "@/components/wall-mentions";
import { PlayerModeration } from "@/components/player-moderation";
import { reactionEmoji } from "@/lib/ui/reaction-emojis";
import {
  liveWallInteractions,
  type WallReply,
  type WallActivity,
  type WallInteractions
} from "@/lib/data/wall-interactions";
import "@/styles/wall-interactions.css";

const WallReactionPlayers = lazy(
  () => import("@/components/wall-reaction-players")
);
const ReactionTooltip = lazy(() =>
  import("@/components/wall-reaction-players").then(m => ({
    default: m.ReactionTooltip
  }))
);
export function WallPostInteractions({
  postId,
  focusedReplyId,
  initialActivity,
  hideUnavailable = false,
  compact = false,
  adapter = liveWallInteractions
}: {
  postId: string;
  focusedReplyId?: string;
  initialActivity?: WallActivity | null;
  hideUnavailable?: boolean;
  compact?: boolean;
  adapter?: WallInteractions;
}) {
  const fmt = useFormatter();
  const t = useTranslations();
  const [activity, setActivity] = useState<WallActivity | null>(
    initialActivity ?? null
  );
  const [open, setOpen] = useState(!!focusedReplyId);
  const [highlight, setHighlight] = useState(focusedReplyId);
  const [branches, setBranches] = useState<Record<string, boolean>>({});
  const [writing, setWriting] = useState(false);
  const focusedNode = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focusedReplyId) return;
    const frame = requestAnimationFrame(() => {
      focusedNode.current?.scrollIntoView({
        block: "center",
        behavior: "instant"
      });
      focusedNode.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusedReplyId]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    initialActivity === null
      ? "Couldn't load this post's activity. Access may have changed."
      : ""
  );
  const [status, setStatus] = useState("");
  const [retry, setRetry] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [gif, setGif] = useState("");
  const [cleanup, setCleanup] = useState<string[]>([]);
  const [unavailable, setUnavailable] = useState(initialActivity === null);
  const [replyTo, setReplyTo] = useState<WallReply | null>(null);
  const [playerFilter, setPlayerFilter] = useState<string | null>(null);
  const [previewReaction, setPreviewReaction] = useState<{
    kind: string;
    anchor: HTMLButtonElement;
    count: number;
  } | null>(null);
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );
  const clearTimer = useCallback(() => clearTimeout(reactionTimer.current), []);
  useEffect(() => clearTimer, [clearTimer]);
  const dismiss = useCallback(() => {
    clearTimer();
    setPreviewReaction(null);
  }, [clearTimer]);
  const fieldId = useId();
  const tipId = fieldId + "-reaction";
  const longPressed = useRef(false);
  function openPlayers(kind: string) {
    dismiss();
    setPlayerFilter(kind);
  }
  function leave() {
    clearTimer();
    reactionTimer.current = setTimeout(() => {
      if (!document.getElementById(tipId)?.contains(document.activeElement))
        dismiss();
    }, 190);
  }
  function previewProps(kind: string, count: number) {
    if (!count) return {};
    function enter(anchor: HTMLButtonElement) {
      dismiss();
      reactionTimer.current = setTimeout(() => {
        if (anchor.isConnected) setPreviewReaction({ kind, anchor, count });
      }, 180);
    }
    return {
      "aria-describedby": previewReaction?.kind === kind ? tipId : undefined,
      "aria-keyshortcuts": "ArrowDown",
      onPointerEnter: (e: React.PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType === "mouse") enter(e.currentTarget);
      },
      onPointerLeave: leave,
      onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
        longPressed.current = false;
        if (e.pointerType === "mouse" || !e.isPrimary) return;
        dismiss();
        reactionTimer.current = setTimeout(() => {
          longPressed.current = true;
          openPlayers(kind);
        }, 480);
      },
      onPointerUp: clearTimer,
      onPointerCancel: dismiss,
      onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      onKeyDown: (e: React.KeyboardEvent<HTMLButtonElement>) => {
        longPressed.current = false;
        if (e.key === "ArrowDown") {
          e.preventDefault();
          openPlayers(kind);
        }
      },
      onFocus: (e: React.FocusEvent<HTMLButtonElement>) => {
        if (e.currentTarget.matches(":focus-visible")) enter(e.currentTarget);
      },
      onBlur: leave,
      onClickCapture: (e: React.MouseEvent) => {
        dismiss();
        if (longPressed.current) {
          e.preventDefault();
          e.stopPropagation();
          longPressed.current = false;
        }
      }
    };
  }
  const uploaded = useRef<{ file: File; path: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const sequence = useRef(0);
  const replyId = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );
  async function discard(path: string) {
    try {
      if (!adapter.discard) throw new Error("File cleanup is unavailable.");
      await adapter.discard(path);
      setCleanup(current => current.filter(item => item !== path));
    } catch {
      setCleanup(current => [...new Set([...current, path])]);
    }
  }
  function changeAttachment(next: File | null, nextGif = "") {
    if (lock.current) return;
    if (
      next &&
      (!next.size ||
        next.size > 6 * 1024 * 1024 ||
        !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(
          next.type
        ))
    ) {
      setError("JPG, PNG, WebP, or GIF, up to 6 MB.");
      if (fileInput.current) fileInput.current.value = "";
      return;
    }
    if (uploaded.current) {
      void discard(uploaded.current.path);
      uploaded.current = null;
    }
    replyId.current = null;
    setError("");
    setFile(next);
    setPreview(next ? URL.createObjectURL(next) : "");
    setGif(nextGif);
    if (fileInput.current) fileInput.current.value = "";
  }
  const cancel = useCallback(() => {
    sequence.current++;
  }, []);
  useEffect(() => {
    const version = ++sequence.current;
    if (initialActivity !== undefined && retry === 0) return cancel;
    void adapter.read(postId).then(
      value => {
        if (version === sequence.current) {
          setActivity(value);
          setUnavailable(false);
          setError("");
        }
      },
      (reason: { code?: string }) => {
        if (version === sequence.current) {
          setActivity(null);
          const hidden =
            hideUnavailable && reason?.code === "WALL_POST_UNAVAILABLE";
          setUnavailable(hidden);
          setError(
            hidden
              ? ""
              : "Couldn't load this post's activity. Please try again."
          );
        }
      }
    );
    return cancel;
  }, [adapter, postId, retry, cancel, initialActivity, hideUnavailable]);

  useEffect(() => {
    if (focusedReplyId || typeof window === "undefined") return;
    const query = new URLSearchParams(window.location.search),
      target = query.get("reply");
    if (query.get("post") !== postId || !target) return;
    const version = ++sequence.current;
    let dispose = () => {};
    void import("@/lib/ui/wall-notification-focus")
      .then(({ watchReplyNotification }) => {
        dispose = watchReplyNotification(
          adapter,
          postId,
          target,
          () => version === sequence.current,
          page => {
            setActivity(page);
            setHighlight(target);
            setOpen(true);
            setError("");
            setUnavailable(false);
          },
          () => {
            setActivity(null);
            setError("Couldn't load this post's activity. Please try again.");
          }
        );
      })
      .catch(() => {
        if (version === sequence.current)
          setError("Couldn't load this post's activity. Please try again.");
      });
    return () => {
      cancel();
      dispose();
    };
  }, [adapter, postId, cancel, focusedReplyId]);

  async function update(
    kind: "like" | "reply" | "more" | "remove" | "react",
    id?: string
  ) {
    if (lock.current || !activity) return;
    if (kind === "reply" && !text.trim() && !file && !gif) return;
    lock.current = true;
    const version = ++sequence.current;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const { applyWallInteraction } =
        await import("@/lib/ui/wall-interaction-update");
      const next = await applyWallInteraction(
        adapter,
        kind,
        postId,
        activity,
        id,
        { id: replyId, text, file, uploaded, gif, parentId: replyTo?.id }
      );
      if (version !== sequence.current) return;
      setActivity(next);
      if (kind === "reply") {
        setWriting(false);
        setReplyTo(null);
        setText("");
        uploaded.current = null;
        setFile(null);
        setPreview("");
        setGif("");
        replyId.current = null;
        setStatus("Reply published");
      }
      if (kind === "remove") {
        if (replyTo?.id === id) setReplyTo(null);
        setStatus("Reply deleted");
        const path =
          next.deletedMediaPath ??
          activity.items.find(item => item.id === id && item.isMe)?.mediaPath;
        if (path) startTransition(() => discard(path));
      }
    } catch (reason) {
      if (version === sequence.current) {
        setActivity(null);
        setError(
          reason instanceof Error
            ? reason.message
            : "Couldn't update this post. Your draft has been kept."
        );
      }
    } finally {
      lock.current = false;
      if (version === sequence.current) setBusy(false);
    }
  }
  if (hideUnavailable && !activity && (!error || unavailable)) return null;
  const controls = (
    <div className="yk-post-actions">
      <button
        type="button"
        {...previewProps("like", activity?.likes ?? 0)}
        className="yk-post-like"
        aria-pressed={activity?.likedByMe ?? false}
        disabled={busy || !activity}
        onClick={() => void update("like")}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill={activity?.likedByMe ? "currentColor" : "none"}
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z" />
        </svg>
        <span className={compact ? "sr-only" : undefined}>
          {activity?.likedByMe ? t("profileUi.liked") : t("profileUi.like")}
        </span>
        {activity && (
          <strong className="yk-action-count">
            {fmt.number(
              activity.likes,
              compact ? { notation: "compact" } : undefined
            )}
          </strong>
        )}
      </button>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={`${fieldId}-thread`}
        disabled={!activity}
        onClick={() => setOpen(value => !value)}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-3 3V11.5a8.5 8.5 0 0 1 8.5-8.5h3a8.5 8.5 0 0 1 8.5 8.5Z" />
        </svg>
        <span className={compact ? "sr-only" : undefined}>
          {t("profileUi.reply")}
        </span>
        {activity && (
          <strong className="yk-action-count">
            {fmt.number(
              activity.replyCount,
              compact ? { notation: "compact" } : undefined
            )}
          </strong>
        )}
      </button>
      <EmojiReactionPicker
        disabled={busy || !activity}
        selected={
          activity?.reactions
            ?.filter(item => item.reactedByMe)
            .map(item => item.emoji) ?? []
        }
        onSelect={emoji => void update("react", emoji)}
      />
    </div>
  );
  const thread =
    activity?.thread ??
    (activity?.items ?? []).map(reply => ({
      reply,
      depth: 0,
      parent: undefined
    }));
  const conversations: (typeof thread)[] = [];
  if (open)
    for (const entry of thread) {
      if (!entry.depth || !conversations.length) conversations.push([]);
      conversations[conversations.length - 1].push(entry);
    }
  const targetInThread =
    replyTo && thread.some(({ reply }) => reply.id === replyTo.id);
  function chooseReply(reply: WallReply | null) {
    setWriting(true);
    setReplyTo(reply);
    replyId.current = null;
    if (reply)
      requestAnimationFrame(() => document.getElementById(fieldId)?.focus());
  }
  const composer = (
    <form
      onSubmit={event => {
        event.preventDefault();
        void update("reply");
      }}
    >
      <div className="yk-reply-target">
        <label htmlFor={fieldId}>
          {replyTo
            ? t("profileUi.replyingTo", { name: replyTo.author.name })
            : t("profileUi.yourReply")}
        </label>
        {replyTo && (
          <button
            type="button"
            disabled={busy}
            onClick={() => chooseReply(null)}
          >
            {t("profileUi.cancelReplyTarget")}
          </button>
        )}
      </div>
      {activity?.publicReplyNotice && (
        <p className="yk-post-status">{t("profileUi.replyVisibilityHint")} </p>
      )}
      <WallMentionTextarea
        id={fieldId}
        className="auth-input"
        placeholder={t("profileUi.writeAReply")}
        maxLength={1000}
        value={text}
        disabled={busy}
        onChange={value => {
          setText(value);
          replyId.current = null;
        }}
      />
      {(preview || gif) && (
        <figure className="yk-reply-attachment">
          <img
            src={preview || gif}
            alt={t("profileUi.replyAttachmentPreview")}
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => changeAttachment(null)}
          >
            {t("profileUi.removeAttachment")}
          </button>
        </figure>
      )}
      <div className="yk-reply-media-actions">
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => fileInput.current?.click()}
        >
          {t("profileUi.addImage")}
        </Button>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          aria-label={t("profileUi.replyImage")}
          hidden
          disabled={busy}
          onChange={event => {
            const next = event.target.files?.[0];
            if (next) changeAttachment(next);
          }}
        />
        <GifPicker
          disabled={busy}
          onSelect={choice => changeAttachment(null, choice.url)}
        />
      </div>
      <p className="yk-post-status">
        {t("profileUi.oneImageOrGIFPerReplyUpTo")}
      </p>
      <div className="yk-reply-submit">
        <span>{text.length}/1000</span>
        <Button
          type="submit"
          disabled={busy || !activity || (!text.trim() && !file && !gif)}
        >
          {busy ? t("collectionShared.sending") : t("profileUi.sendReply")}
        </Button>
      </div>
    </form>
  );
  const hasReactions = activity && !!activity.reactions?.length;
  const tooltip = previewReaction && activity && !playerFilter && (
    <Suspense fallback={null}>
      <ReactionTooltip
        key={previewReaction.kind}
        {...previewReaction}
        postId={postId}
        id={tipId}
        stay={clearTimer}
        leave={leave}
        morePlayers={() => openPlayers(previewReaction.kind)}
        dismiss={dismiss}
      />
    </Suspense>
  );
  const players = playerFilter && activity && (
    <Suspense fallback={<p role="status">{t("profileUi.reactionLoading")}</p>}>
      <WallReactionPlayers
        postId={postId}
        activity={activity}
        initialFilter={playerFilter}
        onClose={() => setPlayerFilter(null)}
      />
    </Suspense>
  );
  const details = (
    <>
      {hasReactions && (
        <div
          className="yk-reaction-chips"
          aria-label={t("profileUi.postReactions")}
        >
          {activity.reactions?.map(item => {
            const choice = reactionEmoji(item.emoji);
            if (!choice) return null;
            return (
              <button
                key={item.emoji}
                {...previewProps(item.emoji, item.count)}
                aria-describedby={
                  previewReaction?.kind === item.emoji
                    ? tipId
                    : fieldId + "-" + item.emoji
                }
                type="button"
                aria-label={t("profileUi.reactionCount", {
                  label: t(
                    `profileUi.emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
                  ),
                  count: item.count
                })}
                aria-pressed={item.reactedByMe}
                disabled={busy}
                onClick={() => void update("react", item.emoji)}
              >
                <span aria-hidden="true">{choice.emoji}</span>
                <strong>{fmt.number(item.count)}</strong>
                <span className="sr-only" id={fieldId + "-" + item.emoji}>
                  {item.reactedByMe
                    ? t("profileUi.removeReaction", {
                        label: t(
                          `profileUi.emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
                        )
                      })
                    : t("profileUi.reactWith", {
                        label: t(
                          `profileUi.emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
                        )
                      })}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {error && (
        <div role="alert" className="yk-post-error">
          <p>{t(gameErrorKey(error, "profileUi.profileUnavailable"))}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setBusy(false);
              setRetry(value => value + 1);
            }}
          >
            {t("profileUi.retry")}
          </Button>
        </div>
      )}
      {status && (
        <p role="status" className="yk-post-status">
          {status
            ? t(gameErrorKey(status, "profileUi.profileUnavailable"))
            : ""}
        </p>
      )}
      {!!cleanup.length && (
        <div className="yk-post-error" role="alert">
          <p>{t("profileUi.attachmentCleanupFailed")} </p>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => {
              for (const path of cleanup) startTransition(() => discard(path));
            }}
          >
            {t("profileUi.retryFileCleanup")}
          </Button>
        </div>
      )}
      {open && (
        <div id={`${fieldId}-thread`} className="yk-post-thread">
          <div className="yk-thread-heading">
            <strong>{t("profileUi.conversation")}</strong>
            <span>
              {t("profileUi.replyCount", { count: activity?.replyCount ?? 0 })}
            </span>
          </div>
          {!targetInThread &&
            (writing || text || file || gif || !thread.length ? (
              composer
            ) : (
              <button
                type="button"
                className="yk-reply-start"
                onClick={() => {
                  setWriting(true);
                  requestAnimationFrame(() =>
                    document.getElementById(fieldId)?.focus()
                  );
                }}
              >
                {t("profileUi.writeAReply")}
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  aria-hidden="true"
                >
                  <path d="m15 5 4 4M4 20l5-1L21 7a2.83 2.83 0 0 0-4-4L5 15z" />
                </svg>
              </button>
            ))}
          {conversations.map(branch => {
            const root = branch[0].reply.id;
            const selected = branch.some(({ reply }) => reply.id === highlight);
            const composing = branch.some(
              ({ reply }) => reply.id === replyTo?.id
            );
            const expanded =
              composing || (branches[root] ?? (selected || branch.length <= 2));
            const shown = expanded ? branch : branch.slice(0, 1);
            return (
              <div key={root} className="yk-reply-branch">
                {shown.map(({ reply, depth, parent }, index) => (
                  <div
                    key={reply.id}
                    className="yk-reply-thread-item"
                    data-depth={Math.min(depth, 2)}
                    data-continues={index < shown.length - 1 || undefined}
                  >
                    <article
                      id={`wall-reply-${reply.id}`}
                      tabIndex={-1}
                      ref={
                        focusedReplyId === reply.id ? focusedNode : undefined
                      }
                      data-wall-reply={reply.id}
                      data-reply-highlight={highlight === reply.id || undefined}
                      className="yk-post-reply"
                    >
                      <Avatar
                        name={reply.author.name}
                        image={reply.author.avatarUrl ?? undefined}
                        size={32}
                      />
                      <div>
                        <header>
                          <Link
                            href={`/profile/${encodeURIComponent(reply.author.id)}?tab=wall`}
                          >
                            {reply.author.name}
                          </Link>
                          <time dateTime={reply.createdAt}>
                            {fmt.dateTime(new Date(reply.createdAt), {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              minute: "2-digit",
                              timeZone:
                                Intl.DateTimeFormat().resolvedOptions().timeZone
                            })}
                          </time>
                          {highlight === reply.id && (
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
                                  onClick={() =>
                                    void update("remove", reply.id)
                                  }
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
                                const node = document.getElementById(
                                  `wall-reply-${parent.id}`
                                );
                                node?.scrollIntoView({ block: "center" });
                                node?.focus({ preventScroll: true });
                              }}
                            >
                              <span className="yk-reply-parent-label">
                                {t("profileUi.replyingTo", {
                                  name: parent.author.name
                                })}
                              </span>
                              {shown[index - 1]?.reply.id !== parent.id &&
                                parent.text && (
                                  <span className="yk-parent-excerpt">
                                    {parent.text}
                                  </span>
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
                        <div className="yk-reply-actions">
                          <button
                            type="button"
                            disabled={busy}
                            aria-expanded={replyTo?.id === reply.id}
                            onClick={() => {
                              setBranches(prev => ({ ...prev, [root]: true }));
                              chooseReply(reply);
                            }}
                          >
                            <svg
                              aria-hidden="true"
                              width="15"
                              height="15"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.7"
                            >
                              <path d="M21 11a9 9 0 0 1-9 9H3l2.4-3.8A9 9 0 1 1 21 11Z" />
                            </svg>
                            {t("profileUi.reply")}
                          </button>
                        </div>
                      </div>
                    </article>
                    {replyTo?.id === reply.id && composer}
                  </div>
                ))}
                {branch.length > 2 && !composing && (
                  <button
                    type="button"
                    className="yk-reply-fold"
                    aria-expanded={expanded}
                    onClick={() => {
                      setBranches(prev => ({ ...prev, [root]: !expanded }));
                      if (expanded)
                        document
                          .getElementById(`wall-reply-${root}`)
                          ?.scrollIntoView({ block: "nearest" });
                    }}
                  >
                    <svg
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth="2"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path d="m6 9 6 6 6-6" />
                    </svg>
                    {expanded
                      ? t("profileUi.collapseBranch")
                      : t("profileUi.expandBranch", {
                          count: branch.length - 1
                        })}
                  </button>
                )}
              </div>
            );
          })}
          {activity && !activity.items.length && (
            <p className="yk-post-status">{t("profileUi.repliesEmptyHint")} </p>
          )}
          {activity?.next && (
            <Button
              variant="secondary"
              disabled={busy}
              onClick={() => void update("more")}
            >
              {t("profileUi.olderReplies")}
            </Button>
          )}
        </div>
      )}
    </>
  );
  if (compact)
    return (
      <div
        className="yk-wall-interactions yk-compact-post-interactions"
        data-post-activity={postId}
      >
        {!error && hasReactions && (
          <div
            className="yk-home-reaction-summary"
            aria-label={t("profileUi.postReactions")}
          >
            {activity.reactions?.map(item => {
              const choice = reactionEmoji(item.emoji);
              if (!choice) return null;
              const label = t(
                `profileUi.emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
              );
              return (
                <button
                  key={item.emoji}
                  {...previewProps(item.emoji, item.count)}
                  type="button"
                  disabled={busy || !activity}
                  aria-pressed={item.reactedByMe}
                  onClick={() => void update("react", item.emoji)}
                  data-selected={item.reactedByMe}
                  aria-label={t("profileUi.reactionCount", {
                    label,
                    count: item.count
                  })}
                >
                  <span aria-hidden="true">{choice.emoji}</span>
                  <strong aria-hidden="true">{fmt.number(item.count)}</strong>
                </button>
              );
            })}
          </div>
        )}
        {tooltip}
        {players}
        {error && !open ? (
          <button
            type="button"
            className="yk-button"
            title={t(gameErrorKey(error, "profileUi.profileUnavailable"))}
            onClick={() => {
              setBusy(false);
              setError("");
              setRetry(value => value + 1);
            }}
          >
            {t("profileUi.retry")}
          </button>
        ) : (
          controls
        )}
        <Modal
          open={open}
          onClose={() => setOpen(false)}
          title={t("profileUi.conversation")}
          className="yk-home-thread-modal"
        >
          {details}
        </Modal>
      </div>
    );
  return (
    <div className="yk-wall-interactions" data-post-activity={postId}>
      {controls}
      {tooltip}
      {players}
      {details}
    </div>
  );
}

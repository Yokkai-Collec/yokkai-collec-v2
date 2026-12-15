"use client";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState
} from "react";
import { useFormatter, useTranslations } from "next-intl";
import { reactionEmoji } from "@/lib/ui/reaction-emojis";
import type { WallFeedback } from "@/lib/data/wall-interactions";
const WallReactionPlayers = lazy(
  () => import("@/components/wall-reaction-players")
);
const ReactionTooltip = lazy(() =>
  import("@/components/wall-reaction-players").then(m => ({
    default: m.ReactionTooltip
  }))
);
export function useWallReactions(
  postId: string,
  activity: WallFeedback | null,
  busy: boolean,
  react: (emoji: string) => void,
  replyId?: string
) {
  const t = useTranslations();
  const fmt = useFormatter();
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
  const tooltip = previewReaction && activity && !playerFilter && (
    <Suspense fallback={null}>
      <ReactionTooltip
        key={previewReaction.kind}
        {...previewReaction}
        postId={postId}
        replyId={replyId}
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
        replyId={replyId}
        activity={activity}
        initialFilter={playerFilter}
        onClose={() => setPlayerFilter(null)}
      />
    </Suspense>
  );

  function chips(compact = false) {
    if (!activity?.reactions?.length) return null;
    return (
      <div
        className={compact ? "yk-home-reaction-summary" : "yk-reaction-chips"}
        aria-label={t(
          replyId ? "profileUi.replyReactions" : "profileUi.postReactions"
        )}
      >
        {activity.reactions.map(item => {
          const choice = reactionEmoji(item.emoji);
          if (!choice) return null;
          const label = t(
            `profileUi.emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
          );
          const actionId = fieldId + "-" + item.emoji;
          return (
            <button
              key={item.emoji}
              {...previewProps(item.emoji, item.count)}
              aria-describedby={
                previewReaction?.kind === item.emoji
                  ? tipId
                  : compact
                    ? undefined
                    : actionId
              }
              type="button"
              aria-label={t("profileUi.reactionCount", {
                label,
                count: item.count
              })}
              aria-pressed={item.reactedByMe}
              data-selected={compact ? item.reactedByMe : undefined}
              disabled={busy}
              onClick={() => react(item.emoji)}
            >
              <span aria-hidden="true" data-reaction={choice.id}>
                {choice.emoji}
              </span>
              <strong aria-hidden="true">{fmt.number(item.count)}</strong>
              {!compact && (
                <span className="sr-only" id={actionId}>
                  {t(
                    item.reactedByMe
                      ? "profileUi.removeReaction"
                      : "profileUi.reactWith",
                    { label }
                  )}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }
  return {
    chips,
    previewProps,
    overlays: (
      <>
        {tooltip}
        {players}
      </>
    )
  };
}

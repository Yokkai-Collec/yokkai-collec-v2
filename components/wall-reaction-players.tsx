"use client";

import { useEffect, useState, useRef, useLayoutEffect } from "react";
import Link from "next/link";
import { useTranslations, useFormatter } from "next-intl";
import { Avatar, Button, Modal } from "@/components/ui";
import { reactionEmoji } from "@/lib/ui/reaction-emojis";
import type { WallFeedback } from "@/lib/data/wall-interactions";
import { createClient } from "@/utils/supabase/client";

type Player = {
  id: string;
  name: string;
  avatarUrl: string | null;
  kinds: string[];
};
function Mark({ kind }: { kind: string }) {
  const t = useTranslations("profileUi");
  if (kind === "like")
    return (
      <svg
        className="yk-like-mark"
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="currentColor"
        role="img"
        aria-label={t("like")}
      >
        <path d="M12 21 3 12a5.8 5.8 0 0 1 8-8l1 1 1-1a5.8 5.8 0 0 1 8 8Z" />
      </svg>
    );
  const choice = reactionEmoji(kind);
  if (!choice) return null;
  return (
    <span
      data-reaction={choice.id}
      role="img"
      aria-label={t(
        `emoji${choice.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
      )}
    >
      {choice.emoji}
    </span>
  );
}

function usePlayers(postId: string, filter: string | null, replyId?: string) {
  const [players, setPlayers] = useState<Player[]>([]);
  const [after, setAfter] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    async function load() {
      try {
        const { data, error } = await createClient()
          .rpc(
            replyId
              ? "get_wall_reply_reaction_players"
              : "get_wall_reaction_players",
            {
              ...(replyId ? { p_reply_id: replyId } : {}),
              p_post_id: postId,
              p_filter: filter,
              p_after: after
            }
          )
          .abortSignal(
            AbortSignal.any([controller.signal, AbortSignal.timeout(12000)])
          );
        if (!active) return;
        if (error || !data) throw new Error();
        const page = data as { items: Player[]; more: boolean };
        setPlayers(prev => (after ? [...prev, ...page.items] : page.items));
        setMore(page.more);
        setState("ready");
      } catch {
        if (!active) return;
        setPlayers([]);
        setState("error");
      }
    }
    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [postId, replyId, filter, after, retry]);
  return {
    players,
    state,
    more,
    loadMore: () => {
      setState("loading");
      setAfter(players[players.length - 1].id);
    },
    retry: () => {
      setAfter(null);
      setState("loading");
      setRetry(n => n + 1);
    }
  };
}
function Players({
  postId,
  replyId,
  filter
}: {
  postId: string;
  replyId?: string;
  filter: string | null;
}) {
  const t = useTranslations("profileUi");
  const { players, state, more, loadMore, retry } = usePlayers(
    postId,
    filter,
    replyId
  );
  return (
    <div className="yk-reactor-list" aria-busy={state === "loading"}>
      {players.map(p => (
        <Link
          key={p.id}
          prefetch={false}
          href={`/profile/${encodeURIComponent(p.id)}`}
        >
          <Avatar size={36} name={p.name} image={p.avatarUrl ?? undefined} />
          <strong>{p.name}</strong>
          <span className="yk-reactor-marks">
            {p.kinds
              .filter(kind => !filter || kind === filter)
              .map(kind => (
                <Mark key={kind} kind={kind} />
              ))}
          </span>
        </Link>
      ))}
      {state === "error" ? (
        <div role="alert">
          {t("reactionLoadError")}{" "}
          <Button variant="secondary" onClick={retry}>
            {t("retry")}
          </Button>
        </div>
      ) : state === "loading" ? (
        <p role="status">{t("reactionLoading")}</p>
      ) : !players.length ? (
        <p role="status">{t("reactionEmpty")}</p>
      ) : (
        more && (
          <Button variant="secondary" onClick={loadMore}>
            {t("loadMore")}
          </Button>
        )
      )}
    </div>
  );
}

export default function WallReactionPlayers({
  activity,
  initialFilter,
  postId,
  replyId,
  onClose
}: {
  initialFilter: string;
  activity: WallFeedback;
  postId: string;
  replyId?: string;
  onClose: () => void;
}) {
  const t = useTranslations("profileUi");
  const [filter, setFilter] = useState<string | null>(initialFilter);
  const options = [
    { emoji: "like", count: activity.likes },
    ...(activity.reactions ?? [])
  ].filter(x => x.count > 0);
  return (
    <Modal
      open
      onClose={onClose}
      className="yk-reactors"
      title={t(replyId ? "replyReactions" : "postReactions")}
    >
      <div className="yk-reactor-filters">
        <button
          type="button"
          aria-pressed={filter === null}
          onClick={() => setFilter(null)}
        >
          {t("allReactions")}
        </button>
        {options.map(x => (
          <button
            type="button"
            key={x.emoji}
            aria-pressed={filter === x.emoji}
            onClick={() => setFilter(x.emoji)}
          >
            <Mark kind={x.emoji} />
            {x.count}
          </button>
        ))}
      </div>
      <Players
        key={filter ?? "all"}
        filter={filter}
        postId={postId}
        replyId={replyId}
      />
    </Modal>
  );
}
export function ReactionTooltip({
  postId,
  replyId,
  kind,
  anchor,
  count,
  id,
  stay,
  leave,
  morePlayers,
  dismiss
}: {
  postId: string;
  replyId?: string;
  kind: string;
  anchor: HTMLButtonElement;
  count: number;
  id: string;
  stay: () => void;
  leave: () => void;
  morePlayers: () => void;
  dismiss: () => void;
}) {
  const t = useTranslations("profileUi");
  const fmt = useFormatter();
  const ref = useRef<HTMLDivElement>(null);
  const { players, state, more } = usePlayers(postId, kind, replyId);
  const names = players.slice(0, 4).map(p => (
    <Link
      key={p.id}
      href={`/profile/${encodeURIComponent(p.id)}`}
      prefetch={false}
    >
      {p.name}
    </Link>
  ));
  const extra =
    (more ? Math.max(count, players.length) : players.length) - names.length;
  if (extra > 0)
    names.push(
      <button type="button" key="more" onClick={morePlayers}>
        {t("otherReactors", { count: extra })}
      </button>
    );
  const message = replyId
    ? kind === "like"
      ? "playersLikedReply"
      : "playersReactedReply"
    : kind === "like"
      ? "playersLiked"
      : "playersReacted";
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor.isConnected) return;
    el.showPopover?.();
    const box = anchor.getBoundingClientRect();
    const { height, width } = el.getBoundingClientRect();
    // The desktop feed can be scaled with CSS zoom. DOMRects are viewport pixels.
    const scale = width / el.offsetWidth || 1;
    const center = box.left + box.width / 2;
    const left = Math.max(
      8,
      Math.min(center - width / 2, window.innerWidth - width - 8)
    );
    const below = box.top - height < 84;
    el.style.left = left / scale + "px";
    el.style.top =
      (below ? box.bottom + 8 : box.top - height - 8) / scale + "px";
    el.style.setProperty(
      "--tip-x",
      Math.max(14, Math.min(width - 14, center - left)) / scale + "px"
    );
    el.dataset.below = String(below);
    return () => el.hidePopover?.();
  }, [anchor, state]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") dismiss();
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [dismiss]);
  return (
    <div
      id={id}
      role="group"
      aria-label={t(replyId ? "replyReactions" : "postReactions")}
      onPointerEnter={stay}
      onPointerLeave={leave}
      onFocus={stay}
      onBlur={leave}
      ref={ref}
      popover="manual"
      className="yk-reaction-tip"
    >
      <div aria-hidden="true">
        <Mark kind={kind} />
      </div>
      <div>
        {state === "loading" ? (
          t("reactionLoading")
        ) : state === "error" ? (
          t("reactionLoadError")
        ) : !players.length ? (
          t("reactionEmpty")
        ) : (
          <>
            <strong>{fmt.list(names, { type: "conjunction" })}</strong>{" "}
            {t(message, { count: players.length })}
          </>
        )}
      </div>
    </div>
  );
}

"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { AuctionPlayerLink } from "@/components/auction-player-link";
import { gameErrorKey } from "@/i18n/game-messages";
import { getAuctionChat, sendAuctionChatMessage } from "@/lib/data/market";
import { Button } from "@/components/ui";
import { PlayerTitle } from "@/components/player-title";
import { EmojiReactionPicker } from "@/components/emoji-reaction-picker";
import { reactionEmoji } from "@/lib/ui/reaction-emojis";
import { insertMessageEmoji } from "@/lib/ui/message-emoji";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import type { PlayerPreviewAdapter } from "@/components/player-profile-preview";
import { AuctionMessageText } from "@/components/auction-message-text";
import { GifPicker, type GifChoice } from "@/components/gif-picker";
import type { ModerationAdapter, ReportInput } from "@/lib/data/moderation";
import { PlayerModeration } from "@/components/player-moderation";
import { StyledPlayerName } from "@/components/styled-player-name";

export type AuctionChatAdapter = {
  get: typeof getAuctionChat;
  send: typeof sendAuctionChatMessage;
  moderation?: ModerationAdapter;
  preview?: PlayerPreviewAdapter;
};
const liveAuctionChat: AuctionChatAdapter = {
  get: getAuctionChat,
  send: sendAuctionChatMessage
};
// Mirrors the server-wide minimum spacing between two chat messages.
const AUCTION_CHAT_SUCCESS_COOLDOWN_SECONDS = 3;
function auctionChatCooldownUntil(
  currentUntil: number,
  delaySeconds: number,
  currentTime = Date.now()
) {
  return Math.max(currentUntil, currentTime + delaySeconds * 1000);
}
/* eslint-disable @next/next/no-img-element -- The auction chat plays the original Giphy GIFs. */
export function AuctionChatPanel({
  auctionId,
  refreshKey,
  finished,
  readOnlyMessage,
  adapter = liveAuctionChat,
  presentation
}: {
  auctionId: string;
  refreshKey: number;
  finished: boolean;
  readOnlyMessage?: string;
  adapter?: AuctionChatAdapter;
  presentation?: {
    id: string;
    title: string;
    hint: string;
    locked: string;
    lockedAction?: ReactNode;
    closed: string;
    reportContext: ReportInput["contextType"];
  };
}) {
  const t = useTranslations();
  const format = useFormatter();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [reportMessage, setReportMessage] = useState("");
  const [chat, setChat] =
    useState<Awaited<ReturnType<typeof getAuctionChat>>>();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [retryUntil, setRetryUntil] = useState(0);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const retryUntilRef = useRef(0);
  const sendLockRef = useRef(false);
  const listRef = useRef<HTMLOListElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const mentionIndexRef = useRef(0);
  const mentionMatch = draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch?.[1].toLocaleLowerCase("en-US");
  const hasMention = !!mentionMatch;
  const mentionOptions = useMemo(
    () =>
      hasMention
        ? (chat?.participants
            .filter(
              participant =>
                !participant.mine &&
                participant.pseudo
                  .toLocaleLowerCase("en-US")
                  .startsWith(mentionQuery ?? "")
            )
            .slice(0, 5) ?? [])
        : [],
    [chat?.participants, hasMention, mentionQuery]
  );
  const [mentionSelection, setMentionSelection] = useState<{
    options: typeof mentionOptions;
    index: number;
  }>();
  const mentionPlayers = [
    ...(chat?.participants ?? []),
    ...(chat?.messages ?? [])
  ];
  const mentionIndex =
    mentionSelection?.options === mentionOptions ? mentionSelection.index : 0;
  const chatRead = useRef(0);
  const readingChat = useRef(false);
  const load = useMemo(
    () => async () => {
      if (readingChat.current || document.hidden) return;
      const read = ++chatRead.current;
      readingChat.current = true;
      try {
        const value = await adapter.get(auctionId);
        if (read !== chatRead.current) return;
        setChat(value);
        setError("");
      } catch (e) {
        if (read === chatRead.current)
          setError(e instanceof Error ? e.message : "Chat unavailable.");
      } finally {
        if (read === chatRead.current) readingChat.current = false;
      }
    },
    [auctionId, adapter]
  );
  useEffect(
    () => () => {
      ++chatRead.current;
      readingChat.current = false;
    },
    [load]
  );
  useEffect(() => {
    const refresh = () => void load();
    const frame = window.requestAnimationFrame(refresh);
    const timer = window.setInterval(refresh, finished ? 30000 : 3000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, [load, finished, refreshKey]);
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chat?.messages.length, chat?.canPost]);
  useEffect(() => {
    const textarea = document.getElementById("auction-chat-message");
    if (
      !(textarea instanceof HTMLTextAreaElement) ||
      mentionOptions.length === 0
    )
      return;
    mentionIndexRef.current = 0;
    const navigate = (event: KeyboardEvent) => {
      if (event.isComposing || mentionIndexRef.current < 0) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        mentionIndexRef.current = -1;
        setMentionSelection({ options: mentionOptions, index: -1 });
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        mentionIndexRef.current =
          (mentionIndexRef.current +
            (event.key === "ArrowDown" ? 1 : -1) +
            mentionOptions.length) %
          mentionOptions.length;
        setMentionSelection({
          options: mentionOptions,
          index: mentionIndexRef.current
        });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        selectMention(mentionOptions[mentionIndexRef.current].pseudo);
      }
    };
    textarea.addEventListener("keydown", navigate);
    return () => textarea.removeEventListener("keydown", navigate);
  }, [mentionOptions]);
  useEffect(() => {
    if (!retryUntil) return;
    const timer = window.setInterval(() => {
      const secondsLeft = Math.max(
        0,
        Math.ceil((retryUntilRef.current - Date.now()) / 1000)
      );
      setRetrySeconds(secondsLeft);
      if (!secondsLeft) {
        retryUntilRef.current = 0;
        setRetryUntil(0);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [retryUntil]);
  function waitToSend(seconds: number) {
    const nextUntil = auctionChatCooldownUntil(retryUntilRef.current, seconds);
    if (nextUntil === retryUntilRef.current) return;
    retryUntilRef.current = nextUntil;
    setRetryUntil(nextUntil);
    setRetrySeconds(Math.ceil((nextUntil - Date.now()) / 1000));
  }
  function insertEmoji(id: string) {
    const emoji = reactionEmoji(id)?.emoji;
    const input = composerRef.current;
    if (!emoji || !input || busy || retryUntilRef.current > Date.now()) return;
    const next = insertMessageEmoji(
      draft,
      emoji,
      input.selectionStart,
      input.selectionEnd,
      500
    );
    if (!next) return;
    setDraft(next.text);
    window.requestAnimationFrame(() => {
      if (!input.isConnected || input.disabled) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(next.caret, next.caret);
    });
  }
  async function send(gif?: GifChoice) {
    const message = draft.trim();
    if (
      (!message && !gif) ||
      busy ||
      sendLockRef.current ||
      retryUntilRef.current > Date.now()
    )
      return;
    sendLockRef.current = true;
    setBusy(true);
    setSendError("");
    try {
      const sent = await adapter.send(auctionId, message, gif?.url);
      ++chatRead.current;
      readingChat.current = false;
      setChat(current => {
        if (!current || current.messages.some(item => item.id === sent.id))
          return current;
        // The send RPC can omit cosmetics until the next chat poll.
        const profileStyle =
          sent.profileStyle ??
          current.participants.find(p => p.userId === sent.userId)
            ?.profileStyle;
        return {
          ...current,
          messages: [...current.messages, { ...sent, profileStyle }]
        };
      });
      if (!gif) setDraft("");
      waitToSend(AUCTION_CHAT_SUCCESS_COOLDOWN_SECONDS);
    } catch (e) {
      if (
        e instanceof Error &&
        "retryAfterSeconds" in e &&
        typeof e.retryAfterSeconds === "number"
      ) {
        waitToSend(e.retryAfterSeconds);
      } else {
        setSendError(
          e instanceof Error ? e.message : "Couldn't send this message."
        );
      }
    } finally {
      sendLockRef.current = false;
      setBusy(false);
    }
  }
  function selectMention(pseudo: string) {
    setDraft(current => current.replace(/@([^\s@]*)$/, `@${pseudo} `));
  }
  return (
    <section
      id={presentation?.id ?? "chat-enchere"}
      className="yk-auction-chat"
      aria-label={presentation?.title ?? t("profileUi.auctionChat")}
    >
      <div className="yk-auction-chat-head">
        <div>
          <h2 className="yk-section-title">
            {presentation?.title ?? t("profileUi.auctionChat")}
          </h2>
          <p>
            {presentation?.hint ?? t("profileUi.auctionChatParticipantsHint")}
          </p>
        </div>
        <span>
          {t("profileUi.chatMessageCount", {
            count: chat?.messages.length ?? 0
          })}
        </span>
      </div>
      {!chat && !error ? (
        <p className="yk-auction-chat-empty">{t("profileUi.loadingChat")}</p>
      ) : chat?.messages.length ? (
        <ol ref={listRef} className="yk-auction-chat-list" aria-live="polite">
          {chat.messages.map(item => (
            <li key={item.id} className={item.mine ? "is-mine" : undefined}>
              <AuctionPlayerLink
                pseudo={item.pseudo}
                userId={item.userId}
                avatar
              >
                <StyledPlayerAvatar
                  name={item.pseudo}
                  image={item.avatarUrl ?? undefined}
                  size={30}
                  cosmetics={item.profileStyle}
                />
              </AuctionPlayerLink>
              <div>
                <p>
                  <AuctionPlayerLink pseudo={item.pseudo} userId={item.userId}>
                    <StyledPlayerName
                      name={item.pseudo}
                      playerId={item.userId}
                      cosmetics={item.profileStyle}
                      fallbackLabel={
                        item.mine && !presentation
                          ? t("profileUi.you")
                          : undefined
                      }
                    />
                    <small
                      className="yk-auction-player-title"
                      data-default-title={
                        !item.profileStyle?.titleId ||
                        item.profileStyle.titleId === "collector"
                      }
                    >
                      <PlayerTitle titleId={item.profileStyle?.titleId} />
                    </small>
                  </AuctionPlayerLink>
                  <time dateTime={item.createdAt}>
                    {format.dateTime(new Date(item.createdAt), {
                      timeZone,
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </time>
                </p>
                {item.gifUrl ? (
                  <img
                    className="yk-auction-chat-gif"
                    src={item.gifUrl}
                    alt={t("profileUi.sharedGIF")}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <AuctionMessageText
                    message={item.message}
                    players={mentionPlayers}
                    adapter={adapter.preview}
                  />
                )}
                {!item.mine && (
                  <PlayerModeration
                    userId={item.userId}
                    pseudo={item.pseudo}
                    contextId={item.id}
                    contextType={presentation?.reportContext}
                    className="yk-auction-chat-moderation"
                    adapter={adapter.moderation}
                    onReported={() =>
                      setReportMessage(
                        "Thanks, your report has been submitted."
                      )
                    }
                    onBlocked={() => void load()}
                  />
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : chat ? (
        <p className="yk-auction-chat-empty">{t("profileUi.noMessagesYet")}</p>
      ) : null}
      {reportMessage && (
        <p role="status" className="text-sm text-ink-2">
          {t(gameErrorKey(reportMessage, "profileUi.profileUnavailable"))}
        </p>
      )}
      {error && (
        <p role="alert" className="yk-auction-alert">
          {t(gameErrorKey(error, "profileUi.profileUnavailable"))}
        </p>
      )}
      {sendError && (
        <p role="alert" className="yk-auction-alert">
          {t(gameErrorKey(sendError, "profileUi.profileUnavailable"))}
        </p>
      )}
      {chat?.canPost && !finished ? (
        <form
          className="yk-auction-chat-form"
          onSubmit={event => {
            event.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="auction-chat-message">
            {t("profileUi.yourMessage")}
          </label>
          <div className="yk-auction-chat-composer">
            <textarea
              id="auction-chat-message"
              ref={composerRef}
              maxLength={500}
              rows={2}
              value={draft}
              disabled={busy}
              aria-autocomplete="list"
              aria-controls="auction-mention-options"
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={t("profileUi.auctionChatPlaceholder")}
            />
            {mentionOptions.length > 0 && mentionIndex >= 0 && (
              <ul
                id="auction-mention-options"
                className="yk-auction-mention-options"
                role="listbox"
                aria-label={t("profileUi.participantsYouCanMention")}
              >
                {mentionOptions.map((participant, index) => (
                  <li key={participant.userId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={index === mentionIndex}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => selectMention(participant.pseudo)}
                    >
                      <StyledPlayerAvatar
                        name={participant.pseudo}
                        image={participant.avatarUrl ?? undefined}
                        size={26}
                        cosmetics={participant.profileStyle}
                      />
                      <span>
                        @
                        <StyledPlayerName
                          name={participant.pseudo}
                          playerId={participant.userId}
                          cosmetics={participant.profileStyle}
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="yk-auction-chat-toolbar">
            <div className="yk-auction-chat-tools">
              <GifPicker
                disabled={busy || retrySeconds > 0}
                onSelect={gif => void send(gif)}
              />
              <EmojiReactionPicker
                mode="message"
                disabled={busy || retrySeconds > 0}
                selected={[]}
                onSelect={insertEmoji}
              />
            </div>
            <span>
              {t("profileUi.chatComposerHint", { count: draft.length })}
            </span>
            <Button
              type="submit"
              className="yk-auction-chat-send"
              disabled={busy || retrySeconds > 0 || !draft.trim()}
              aria-label={
                retrySeconds > 0
                  ? t("profileUi.auctionSendCooldown")
                  : undefined
              }
            >
              {busy
                ? t("market.sending")
                : retrySeconds > 0
                  ? `${retrySeconds} s`
                  : t("profileUi.send")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="yk-auction-chat-locked">
            {finished
              ? (presentation?.closed ?? t("profileUi.auctionChatClosed"))
              : (readOnlyMessage ??
                presentation?.locked ??
                t("profileUi.placeABidToJoinTheChat"))}
          </p>
          {!finished && presentation?.lockedAction}
        </>
      )}
    </section>
  );
}
/* eslint-enable @next/next/no-img-element */

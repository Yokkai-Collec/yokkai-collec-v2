"use client";
import "@/styles/wall-interactions.css";
import { useTranslations } from "next-intl";

import { useEffect, useId, useRef, useState } from "react";
import { Modal } from "@/components/ui";
import { REACTION_EMOJIS } from "@/lib/ui/reaction-emojis";

export function EmojiReactionPicker({
  disabled,
  selected,
  onSelect,
  mode = "reaction"
}: {
  disabled: boolean;
  selected: string[];
  onSelect: (emoji: string) => void;
  mode?: "reaction" | "message" | "reply";
}) {
  const t = useTranslations();
  const message = mode === "message";
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const searchId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  function close() {
    restoreFocus.current = !message;
    setOpen(false);
  }
  useEffect(() => {
    if (open || disabled || !restoreFocus.current) return;
    const frame = requestAnimationFrame(() => {
      restoreFocus.current = false;
      trigger.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [open, disabled]);
  const filtered = !open
    ? []
    : REACTION_EMOJIS.filter(
        item =>
          (!message || item.id !== "point-laugh") &&
          (category === "All" || category === item.group) &&
          `${item.label} ${item.id} ${item.emoji} ${t(`profileUi.emoji${item.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`)}`
            .toLowerCase()
            .includes(query.trim().toLowerCase())
      );
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={message ? "yk-message-emoji-trigger" : "yk-add-reaction"}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t(
          message ? "privateMessages.addEmoji" : "profileUi.addEmojiReaction"
        )}
        onClick={() => {
          setOpen(true);
          setQuery("");
          setCategory("All");
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M19 13a8 8 0 1 1-8-9" />
          <path d="M8 13s1 2 4 2 4-2 4-2M8 9h.01M14 9h.01M18 3v6M15 6h6" />
        </svg>
        {!message && <span>{t("profileUi.react")}</span>}
      </button>
      <Modal
        open={open}
        onClose={close}
        title={t(
          message ? "privateMessages.chooseEmoji" : "profileUi.pickYourReaction"
        )}
        className="yk-reaction-modal"
      >
        {!message && (
          <p className="yk-reaction-intro">
            {t(
              mode === "reply"
                ? "profileUi.replyPickerHint"
                : "profileUi.reactionPickerHint"
            )}{" "}
          </p>
        )}
        <label htmlFor={searchId} className="sr-only">
          {t("profileUi.searchReactions")}{" "}
        </label>
        <input
          id={searchId}
          type="search"
          className="auth-input yk-reaction-search"
          placeholder={t("profileUi.searchEmojis")}
          value={query}
          onChange={event => setQuery(event.target.value)}
        />
        <div
          className="yk-reaction-categories"
          aria-label={t("profileUi.emojiCategories")}
        >
          {["All", "Popular", "Faces", "Celebrate"].map(group => (
            <button
              type="button"
              key={group}
              aria-pressed={category === group}
              onClick={() => setCategory(group)}
            >
              {t(`profileUi.emojiGroup${group}`)}
            </button>
          ))}
        </div>
        <div
          className="yk-reaction-grid"
          aria-label={t("profileUi.emojiReactions")}
        >
          {filtered.map(item => (
            <button
              type="button"
              key={item.id}
              title={t(
                `profileUi.emoji${item.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
              )}
              aria-label={t(
                message ? "privateMessages.insertEmoji" : "profileUi.reactWith",
                {
                  label: t(
                    `profileUi.emoji${item.id.replace(/(^|-)(\w)/g, (_, _separator, letter: string) => letter.toUpperCase())}`
                  )
                }
              )}
              aria-pressed={message ? undefined : selected.includes(item.id)}
              onClick={() => {
                onSelect(item.id);
                close();
              }}
            >
              <span
                aria-hidden="true"
                data-reaction={message ? undefined : item.id}
              >
                {item.emoji}
              </span>
            </button>
          ))}
        </div>
        {!filtered.length && (
          <p className="yk-reaction-empty" role="status">
            {t("profileUi.reactionSearchEmpty")}{" "}
          </p>
        )}
        {!message && (
          <p className="yk-reaction-hint">
            {t("profileUi.reactionRemoveHint")}{" "}
          </p>
        )}
      </Modal>
    </>
  );
}

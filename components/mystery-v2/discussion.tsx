import { useId, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  AuctionChatPanel,
  type AuctionChatAdapter
} from "@/components/auction-chat-panel";
import { Icon } from "./art";
import styles from "./auction-room.module.css";

export function AuctionDiscussion({
  auctionId,
  adapter,
  ended,
  spectator,
  bidCount,
  children
}: {
  auctionId: string;
  adapter?: AuctionChatAdapter;
  ended: boolean;
  spectator: boolean;
  bidCount: number;
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  const titleId = useId();
  const panel = useRef<HTMLDialogElement>(null);
  const [expanded, setExpanded] = useState(false);
  const label = t(expanded ? "collapseChat" : "expandChat");

  // Keep the thread, composer draft and cooldown mounted in both views.
  function toggle() {
    const dialog = panel.current;
    if (!dialog) return;
    const list = dialog.querySelector(".yk-auction-chat-list");
    const atBottom =
      list && list.scrollHeight - list.scrollTop - list.clientHeight < 2;
    dialog.close();
    if (expanded) dialog.show();
    else dialog.showModal();
    if (atBottom) list.scrollTop = list.scrollHeight;
    setExpanded(!expanded);
  }

  return (
    <div className={styles.chatSlot}>
      <dialog
        ref={panel}
        open
        closedby={expanded ? "any" : "none"}
        className={`mv-box mv-discussion ${styles.chat}`}
        aria-labelledby={titleId}
        onCancel={event => {
          event.preventDefault();
          if (expanded) toggle();
        }}
      >
        <header className={styles.chatHead}>
          <h2 id={titleId}>
            <Icon name="chat" size={22} />
            {t("chat")}
          </h2>
          <button
            type="button"
            aria-label={label}
            title={label}
            onClick={toggle}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path
                d={
                  expanded
                    ? "M9 3v6H3m12-6v6h6M3 15h6v6m12-6h-6v6"
                    : "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"
                }
              />
            </svg>
          </button>
        </header>
        <div className={styles.liveBid} role="group" aria-label={t("leader")}>
          {children}
        </div>
        <AuctionChatPanel
          auctionId={auctionId}
          adapter={adapter}
          refreshKey={bidCount}
          finished={ended}
          readOnlyMessage={spectator ? t("finale.chat") : undefined}
        />
      </dialog>
    </div>
  );
}

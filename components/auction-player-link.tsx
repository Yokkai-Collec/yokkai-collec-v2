"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  createContext,
  useContext,
  useState,
  type KeyboardEvent,
  type ReactNode
} from "react";
import { createPortal } from "react-dom";
import {
  PlayerProfilePreview,
  type PlayerPreviewAdapter
} from "@/components/player-profile-preview";

type SelectedPlayer = {
  userId: string;
  pseudo: string;
  trigger: HTMLElement;
};

const OpenProfile = createContext<((player: SelectedPlayer) => void) | null>(
  null
);

// The first card dialog loads asynchronously. Focus can still be on the
// profile when Escape is pressed, so dismiss the child first.
function closeNestedDialog(event: KeyboardEvent<HTMLDivElement>) {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    !(event.target instanceof Element)
  )
    return;
  const profile = event.target.closest("dialog");
  if (!profile?.classList.contains("yk-player-preview")) return;
  const dialog = profile.querySelector<HTMLDialogElement>("dialog:modal");
  if (!dialog) return;
  event.preventDefault();
  dialog.close();
}

// Keep the preview mounted even if a new bid replaces the leader or a chat row.
export function AuctionRoom({
  adapter,
  children,
  className
}: {
  adapter?: PlayerPreviewAdapter;
  children: ReactNode;
  className: string;
}) {
  const [player, select] = useState<SelectedPlayer | null>(null);
  return (
    <OpenProfile.Provider value={select}>
      <div
        className={className}
        onKeyDownCapture={player ? closeNestedDialog : undefined}
      >
        {children}
        {player &&
          createPortal(
            <PlayerProfilePreview
              key={player.userId}
              player={player}
              adapter={adapter}
              returnFocus={player.trigger}
              onClose={() => select(null)}
            />,
            document.body
          )}
      </div>
    </OpenProfile.Provider>
  );
}

export function AuctionPlayerLink({
  pseudo,
  userId,
  avatar = false,
  children
}: {
  pseudo?: string;
  userId?: string;
  avatar?: boolean;
  children: ReactNode;
}) {
  const open = useContext(OpenProfile);
  const t = useTranslations("playerPreview");
  if (!pseudo || pseudo === "Deleted player" || pseudo === "Joueur supprimé")
    return <>{children}</>;
  const href = "/profile/" + encodeURIComponent(pseudo);
  // Other auction chats keep their existing navigation.
  if (!open)
    return avatar ? <>{children}</> : <Link href={href}>{children}</Link>;
  return (
    <Link
      href={href}
      prefetch={false}
      className={avatar ? "mv-profile-avatar" : "mv-profile-name"}
      aria-label={avatar ? t("open", { name: pseudo }) : undefined}
      aria-haspopup="dialog"
      onClick={event => {
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey ||
          (event.target instanceof Element &&
            event.target.closest("[data-pro-badge]"))
        )
          return;
        event.preventDefault();
        // Bid history exposes only the public handle. get_profile accepts either.
        open({
          userId: userId ?? pseudo,
          pseudo,
          trigger: event.currentTarget
        });
      }}
    >
      {children}
    </Link>
  );
}

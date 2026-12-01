"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import {
  StyledPlayerName,
  type PlayerCosmetics
} from "@/components/styled-player-name";
import {
  AuctionChatPanel,
  type AuctionChatAdapter
} from "@/components/community-views";
import { Karas } from "@/components/ui";
import type { AuctionChat } from "@/lib/data/market";
import type { ChristmasState } from "@/lib/data/christmas-event";
import { createClient } from "@/utils/supabase/client";
import "@/styles/christmas-tree.css";

type DonorIdentity = {
  pseudo: string | null;
  avatarUrl: string | null;
  cosmetics: PlayerCosmetics | null;
};
type Donor = DonorIdentity & { place: number; total: number; mine: boolean };
type Donation = DonorIdentity & {
  id: string;
  createdAt: string;
  amount: number;
};
type TreeBoard = {
  totalDonated: number;
  contributorCount: number;
  myPlace: number | null;
  finalized: boolean;
  ranking: Donor[];
  recentDonations: Donation[];
};
type Notice = { key: string; error: boolean };

function DonorProfile({ donor, size }: { donor: DonorIdentity; size: number }) {
  const t = useTranslations("christmas.tree");
  if (!donor.pseudo) return <strong>{t("formerPlayer")}</strong>;

  return (
    <Link
      className="yk-tree-donor-profile"
      href={`/profile/${encodeURIComponent(donor.pseudo)}`}
      aria-label={donor.pseudo}
    >
      <StyledPlayerAvatar
        name={donor.pseudo}
        image={donor.avatarUrl ?? undefined}
        cosmetics={donor.cosmetics}
        size={size}
      />
      <strong>
        <StyledPlayerName
          name={donor.pseudo}
          cosmetics={donor.cosmetics ?? undefined}
        />
      </strong>
    </Link>
  );
}

const prizeIds = [
  "christmas_tree_gold",
  "christmas_tree_silver",
  "christmas_tree_bronze"
] as const;
const presetAmounts = [250, 500, 1000];
const lights = [
  [51, 24],
  [44, 31],
  [57, 34],
  [39, 43],
  [60, 44],
  [48, 47],
  [55, 53],
  [31, 55],
  [65, 56],
  [41, 58],
  [55, 64],
  [34, 65],
  [69, 66],
  [28, 73],
  [48, 73],
  [60, 77],
  [72, 79],
  [40, 82]
];

function createTreeChatAdapter(): AuctionChatAdapter {
  let request: { key: string; id: string } | undefined;
  return {
    async get() {
      const { data, error } = await createClient().rpc(
        "get_christmas_tree_chat"
      );
      if (error || !data) throw new Error("Chat unavailable.");
      return data as AuctionChat;
    },
    async send(_room, message, gifUrl) {
      const key = JSON.stringify([message, gifUrl]);
      if (request?.key !== key) request = { key, id: crypto.randomUUID() };
      const { data, error } = await createClient().rpc(
        "send_christmas_tree_message",
        {
          p_message: message,
          p_request: request.id,
          p_gif_url: gifUrl ?? null
        }
      );
      if (error?.message === "CHRISTMAS_CHAT_RATE_LIMITED") {
        const seconds = Number(error.details);
        throw Object.assign(
          new Error("Slow down. Please try again in a few seconds."),
          {
            retryAfterSeconds:
              Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : 3
          }
        );
      }
      if (error?.message === "CHAT_GIF_INVALID")
        throw new Error("This GIF is invalid.");
      if (error || !data) throw new Error("Couldn't send this message.");
      const chat = data as AuctionChat & { sentId: string };
      const sent = chat.messages.find(item => item.id === chat.sentId);
      if (!sent) throw new Error("Couldn't send this message.");
      request = undefined;
      return sent;
    }
  };
}

function TreeChatPanel({
  contributed,
  active
}: {
  contributed: number;
  active: boolean;
}) {
  const t = useTranslations("christmas.tree");
  const [adapter] = useState(createTreeChatAdapter);
  return (
    <div className="yk-tree-chat">
      {contributed > 0 ? (
        <AuctionChatPanel
          auctionId="christmas-tree"
          refreshKey={contributed}
          finished={!active}
          adapter={adapter}
          presentation={{
            id: "tree-chat",
            title: t("chatTitle"),
            hint: t("participantsHint"),
            locked: t("chatLocked"),
            closed: t("chatClosed"),
            reportContext: "christmas_chat"
          }}
        />
      ) : (
        <section className="yk-auction-chat" aria-labelledby="locked-tree-chat">
          <div className="yk-auction-chat-head">
            <h2 id="locked-tree-chat" className="yk-section-title">
              {t("chatTitle")}
            </h2>
            <span>{t("donorsOnly")}</span>
          </div>
          <div className="yk-tree-chat-locked">
            <p className="yk-auction-chat-locked">{t("chatLocked")}</p>
            {active && (
              <a
                className="yk-christmas-button"
                data-variant="secondary"
                href="#christmas-donation"
              >
                {t("donateLink")}
              </a>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export function ChristmasCommunityTree({
  event,
  failed,
  pending,
  notice,
  onAction
}: {
  event: ChristmasState | null;
  failed: boolean;
  pending: boolean;
  notice?: Notice;
  onAction: (action: "donate" | "tree", value?: number) => Promise<boolean>;
}) {
  const t = useTranslations("christmas.tree");
  const christmas = useTranslations("christmas");
  const titles = useTranslations("playerTitles");
  const format = useFormatter();
  const [amount, setAmount] = useState("250");
  const [board, setBoard] = useState<TreeBoard>();
  const [loadError, setLoadError] = useState(false);
  const contributed = event?.contributed ?? 0;
  const hasEvent = !!event;
  const active = !!event?.active;
  const full = !!event && event.total >= event.goal;
  const totalDonated = Math.max(event?.total ?? 0, board?.totalDonated ?? 0);
  const progress = event ? event.total / event.goal : 0;
  const donation = Number(amount);
  const insufficient = !!event && donation > event.balance;
  const canDonate =
    active &&
    !pending &&
    Number.isSafeInteger(donation) &&
    donation > 0 &&
    donation <= 2147483647 &&
    !insufficient;
  const karas = (value: number) => format.number(value);

  useEffect(() => {
    if (!hasEvent) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.hidden) return;
      try {
        const { data, error } = await createClient()
          .rpc("get_christmas_tree")
          .abortSignal(controller.signal);
        if (error || !data) throw error;
        if (!controller.signal.aborted) {
          setBoard(data as TreeBoard);
          setLoadError(false);
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 12000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [contributed, hasEvent]);

  const ranking = board?.ranking ?? [];
  const donations = board?.recentDonations ?? [];
  const timeZone = "Europe/Paris";
  const dayFormat = { day: "numeric", month: "short", timeZone } as const;
  const today = format.dateTime(new Date(), dayFormat);

  return (
    <section
      id="tree"
      className="yk-community-tree"
      aria-labelledby="tree-title"
    >
      <TreeChatPanel contributed={contributed} active={active} />
      <div className="yk-tree-hero">
        <div className="yk-tree-copy">
          <h2 id="tree-title">{christmas("treeTitle")}</h2>
          {!event && (
            <p role="status">{christmas(failed ? "unavailable" : "loading")}</p>
          )}
          {event && (
            <>
              <div className="yk-tree-progress">
                <div>
                  <span>{t("totalDonated")}</span>
                  <strong>{karas(totalDonated)}</strong>
                </div>
                <div>
                  <span>{t("goal")}</span>
                  <strong>
                    {christmas("walletAmount", { amount: karas(event.goal) })}
                  </strong>
                </div>
                <progress
                  id="christmas-progress"
                  aria-label={t("progressLabel")}
                  max={event.goal}
                  value={event.total}
                />
                <p className="yk-tree-progress-status">
                  {full
                    ? t("treeFull")
                    : t("remaining", {
                        amount: karas(event.goal - event.total)
                      })}
                </p>
              </div>
              <dl className="yk-tree-stats">
                <div>
                  <dt>{t("contributors")}</dt>
                  <dd>{board ? karas(board.contributorCount) : "—"}</dd>
                </div>
                <div>
                  <dt>{t("myDonation")}</dt>
                  <dd>
                    {christmas("walletAmount", { amount: karas(contributed) })}
                  </dd>
                </div>
              </dl>
              <div className="yk-tree-reward">
                <div>
                  <strong>{t("rewardTitle")}</strong>
                  <p>{t("rewardDetails")}</p>
                </div>
                {full && (
                  <button
                    className="yk-christmas-button"
                    type="button"
                    data-variant="secondary"
                    disabled={!active || event.treeRewardClaimed || pending}
                    onClick={() => void onAction("tree")}
                  >
                    {christmas(
                      event.treeRewardClaimed ? "claimed" : "treeClaim"
                    )}
                  </button>
                )}
              </div>
              <div id="christmas-donation">
                {active && (
                  <form
                    className="yk-tree-donate"
                    onSubmit={async submit => {
                      submit.preventDefault();
                      if (canDonate && (await onAction("donate", donation))) {
                        setAmount("");
                      }
                    }}
                  >
                    <div className="yk-tree-presets">
                      {presetAmounts.map(preset => (
                        <button
                          key={preset}
                          type="button"
                          aria-pressed={donation === preset}
                          disabled={pending || preset > event.balance}
                          onClick={() => setAmount(String(preset))}
                        >
                          {christmas("walletAmount", { amount: karas(preset) })}
                        </button>
                      ))}
                    </div>
                    <div className="yk-tree-donate-row">
                      <label>
                        {christmas("donationAmount")}
                        <input
                          type="number"
                          min={1}
                          max={2147483647}
                          step={1}
                          inputMode="numeric"
                          value={amount}
                          disabled={pending}
                          aria-invalid={insufficient || undefined}
                          aria-describedby={
                            insufficient ? "tree-donation-error" : undefined
                          }
                          onChange={change => setAmount(change.target.value)}
                        />
                      </label>
                      <button
                        type="submit"
                        className="yk-christmas-button"
                        disabled={!canDonate}
                      >
                        {christmas("donate")}
                      </button>
                    </div>
                    {insufficient && (
                      <p
                        id="tree-donation-error"
                        className="yk-tree-error"
                        role="status"
                      >
                        {christmas("insufficient")}
                      </p>
                    )}
                  </form>
                )}
              </div>
            </>
          )}
          {notice && (
            <p
              className={
                notice.error ? "yk-tree-error" : "yk-tree-confirmation"
              }
              role="status"
            >
              {christmas(notice.key)}
            </p>
          )}
        </div>
        <div className="yk-tree-illustration" aria-hidden="true">
          <Image
            src="/assets/events/christmas/community-tree.webp"
            alt=""
            width={700}
            height={850}
            unoptimized
          />
          {lights.map(([left, top], index) => (
            <span
              className="yk-tree-bulb"
              key={index}
              data-lit={
                index < Math.floor(lights.length * progress) || undefined
              }
              style={{ left: `${left}%`, top: `${top}%` }}
            />
          ))}
        </div>
      </div>

      <section
        className="yk-tree-surface yk-tree-ranking"
        aria-labelledby="tree-ranking-title"
      >
        <div className="yk-tree-surface-heading">
          <h3 id="tree-ranking-title">{t("rankingTitle")}</h3>
          {(board?.finalized || board?.myPlace) && (
            <div className="yk-tree-ranking-badges">
              {board.finalized && (
                <span className="yk-tree-status">{t("rankingFinal")}</span>
              )}
              {board.myPlace && (
                <span className="yk-tree-status">
                  {t("myRank", { rank: board.myPlace })}
                </span>
              )}
            </div>
          )}
        </div>
        <p className="yk-tree-ranking-caption">
          {t(
            board?.finalized
              ? "titlesGranted"
              : event && !active
                ? "rankingPending"
                : "titlesAtClose"
          )}
        </p>
        <ol className="yk-tree-podium">
          {prizeIds.map((title, index) => {
            const donor = ranking.find(row => row.place === index + 1);
            return (
              <li
                key={title}
                data-place={index + 1}
                data-mine={donor?.mine || undefined}
              >
                <div className="yk-tree-podium-donor">
                  {donor ? (
                    <>
                      <DonorProfile donor={donor} size={36} />
                      <Karas amount={donor.total} />
                    </>
                  ) : (
                    <span>{t("unplaced")}</span>
                  )}
                </div>
                <div className="yk-tree-podium-step">
                  <span className="yk-tree-medal">#{index + 1}</span>
                  <span>{titles(`names.${title}`)}</span>
                </div>
              </li>
            );
          })}
        </ol>
        {loadError && (
          <p className="yk-tree-error" role="status">
            {t("rankingUnavailable")}
          </p>
        )}
        {ranking.length > 3 && (
          <ol
            className="yk-tree-ranking-list"
            start={4}
            tabIndex={0}
            aria-labelledby="tree-ranking-title"
          >
            {ranking
              .filter(row => row.place > 3)
              .map(row => (
                <li key={row.place} data-mine={row.mine || undefined}>
                  <span>#{row.place}</span>
                  <DonorProfile donor={row} size={28} />
                  <Karas amount={row.total} />
                </li>
              ))}
          </ol>
        )}
      </section>

      <section
        className="yk-auction-history yk-tree-activity"
        aria-labelledby="tree-recent-title"
      >
        <h3 id="tree-recent-title" className="yk-section-title">
          {t("recentTitle")}
          {donations.length > 0 && ` (${format.number(donations.length)})`}
        </h3>
        {donations.length ? (
          <ol
            className="yk-auction-history-list mt-4"
            tabIndex={0}
            aria-labelledby="tree-recent-title"
          >
            {donations.map(donation => {
              const name = donation.pseudo ?? t("formerPlayer");
              const date = new Date(donation.createdAt);
              const day = format.dateTime(date, dayFormat);
              const time = format.dateTime(date, {
                hour: "2-digit",
                minute: "2-digit",
                timeZone
              });
              return (
                <li key={`${donation.createdAt}-${donation.id}`}>
                  <StyledPlayerAvatar
                    name={name}
                    image={donation.avatarUrl ?? undefined}
                    cosmetics={donation.cosmetics}
                    size={28}
                  />
                  <p className="min-w-0 flex-1 text-sm">
                    {donation.pseudo ? (
                      <Link
                        href={`/profile/${encodeURIComponent(donation.pseudo)}`}
                        aria-label={name}
                        className="font-semibold hover:text-accent-gold"
                      >
                        <StyledPlayerName
                          name={name}
                          cosmetics={donation.cosmetics ?? undefined}
                        />
                      </Link>
                    ) : (
                      <strong>{name}</strong>
                    )}
                    <span className="text-ink-3"> · </span>
                    <span className="text-karas tabular-nums">
                      {christmas("walletAmount", {
                        amount: karas(donation.amount)
                      })}
                    </span>
                    <span className="text-ink-3"> · </span>
                    <time
                      dateTime={donation.createdAt}
                      title={`${day}, ${time}`}
                      className="text-ink-3 tabular-nums"
                    >
                      {day === today ? time : `${day}, ${time}`}
                    </time>
                  </p>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="yk-tree-ranking-caption" role="status">
            {t(
              board
                ? "recentEmpty"
                : loadError || failed
                  ? "recentUnavailable"
                  : "recentLoading"
            )}
          </p>
        )}
      </section>
    </section>
  );
}

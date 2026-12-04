"use client";

import { useEffect, useState, type CSSProperties } from "react";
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
import {
  christmasTreeGiftUrl,
  verifyChristmasDiscordUrl,
  type ChristmasState
} from "@/lib/data/christmas-event";
import type { AuctionChat } from "@/lib/data/market";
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
const milestones = [25, 50, 75, 100];
const lights = [
  [26, 84],
  [42, 84],
  [57, 83],
  [73, 83],
  [35, 78],
  [63, 77],
  [22, 73],
  [46, 74],
  [72, 72],
  [30, 66],
  [56, 67],
  [68, 64],
  [33, 59],
  [47, 60],
  [65, 57],
  [41, 54],
  [56, 52],
  [62, 49],
  [37, 46],
  [46, 42],
  [58, 41],
  [40, 35],
  [55, 32],
  [49, 26]
];
const sparkles = [
  [22, 62, 0.5],
  [77, 56, 0.5],
  [29, 42, 0.75],
  [68, 33, 0.75],
  [19, 39, 1],
  [80, 31, 1],
  [86, 69, 1]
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
  onAction: (action: "donate", value: number) => Promise<boolean>;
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
  const progress = event ? Math.min(event.total / event.goal, 1) : 0;
  const displayProgress = Math.floor(progress * 1000) / 1000;
  const percentage = (value: number) =>
    format.number(value, { style: "percent", maximumFractionDigits: 1 });
  const nextMilestone = milestones.find(
    milestone => progress * 100 < milestone
  );
  const litCount = Math.floor(lights.length * progress);
  const milestoneRewards = [
    t("milestoneShopGift"),
    christmas("tree.milestoneSSR"),
    christmas("tree.milestoneDoubleSSR"),
    t("milestoneLR")
  ];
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
      <div className="yk-tree-hero">
        <div className="yk-tree-copy">
          <h2 id="tree-title">{christmas("treeTitle")}</h2>
          {!event && (
            <p role="status">{christmas(failed ? "unavailable" : "loading")}</p>
          )}
          {event && (
            <>
              <div className="yk-tree-progress" data-full={full || undefined}>
                <div
                  className="yk-tree-illustration"
                  aria-hidden="true"
                  data-complete={full || undefined}
                  style={
                    {
                      "--tree-brightness": 0.75 + 0.4 * progress,
                      "--tree-glow": 0.22 + 0.63 * progress
                    } as CSSProperties
                  }
                >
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
                      data-lit={index < litCount || undefined}
                      style={
                        {
                          left: `${left}%`,
                          top: `${top}%`,
                          "--light-delay": `${(index % 6) * 55}ms`
                        } as CSSProperties
                      }
                    />
                  ))}
                  {sparkles.map(([left, top, threshold], index) => (
                    <span
                      key={index}
                      className="yk-tree-sparkle"
                      data-lit={progress >= threshold || undefined}
                      style={
                        {
                          left: `${left}%`,
                          top: `${top}%`,
                          "--light-delay": `${index * 230}ms`
                        } as CSSProperties
                      }
                    />
                  ))}
                  <span className="yk-tree-star" />
                </div>
                <div className="yk-tree-progress-details">
                  <div className="yk-tree-progress-summary">
                    <div className="yk-tree-progress-percent">
                      <span>{t("progressShort")}</span>
                      <strong>{percentage(displayProgress)}</strong>
                    </div>
                    <dl className="yk-tree-progress-totals">
                      <div>
                        <dt>{t("totalDonated")}</dt>
                        <dd>{karas(totalDonated)}</dd>
                      </div>
                      <div>
                        <dt>{t("goal")}</dt>
                        <dd>
                          {christmas("walletAmount", {
                            amount: karas(event.goal)
                          })}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <progress
                    id="christmas-progress"
                    className="sr-only"
                    aria-label={t("progressLabel")}
                    max={event.goal}
                    value={event.total}
                  />
                  <div className="yk-tree-meter" aria-hidden="true">
                    <div className="yk-tree-meter-track">
                      <span style={{ width: `${progress * 100}%` }} />
                    </div>
                    <ol className="yk-tree-milestones">
                      {milestones.map(milestone => (
                        <li
                          key={milestone}
                          data-reached={
                            progress * 100 >= milestone || undefined
                          }
                        >
                          {percentage(milestone / 100)}
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div className="yk-tree-progress-status">
                    <p>
                      {full
                        ? t("treeFull")
                        : t("remaining", {
                            amount: karas(event.goal - event.total)
                          })}
                    </p>
                    {nextMilestone !== undefined && (
                      <small>
                        {t("nextMilestone", {
                          progress: percentage(nextMilestone / 100)
                        })}
                      </small>
                    )}
                  </div>
                  <dl className="yk-tree-stats">
                    <div>
                      <dt>{t("contributors")}</dt>
                      <dd>{board ? karas(board.contributorCount) : "—"}</dd>
                    </div>
                    <div>
                      <dt>{t("myDonation")}</dt>
                      <dd>
                        {christmas("walletAmount", {
                          amount: karas(contributed)
                        })}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
              <div className="yk-tree-controls">
                <div className="yk-tree-contribution">
                  <section
                    className="yk-tree-reward"
                    aria-labelledby="tree-rewards-title"
                  >
                    <h3 id="tree-rewards-title">{t("milestoneRewards")}</h3>
                    <ol className="yk-tree-reward-list">
                      {milestones.map((milestone, index) => {
                        const reached =
                          event.total * 100 >= event.goal * milestone;
                        const claimed =
                          milestone === 100
                            ? event.treeRewardClaimed
                            : event.treeMilestonesClaimed?.includes(milestone);
                        const label = percentage(milestone / 100);
                        const reward = milestoneRewards[index];
                        const verifyDiscord =
                          milestone > 25 && event.discordVerified === false;
                        return (
                          <li
                            key={milestone}
                            data-reached={reached || undefined}
                            data-next={milestone === nextMilestone || undefined}
                          >
                            <span className="yk-tree-reward-percent">
                              {label}
                            </span>
                            <span className="yk-tree-reward-name">
                              {reward}
                            </span>
                            {milestone === 25 &&
                            reached &&
                            active &&
                            !claimed ? (
                              <Link
                                className="yk-tree-reward-status yk-christmas-text-link"
                                href={christmasTreeGiftUrl}
                                prefetch={false}
                              >
                                {t("chooseShopGift")}
                              </Link>
                            ) : (
                              <span
                                className="yk-tree-reward-status"
                                data-delivered={claimed || undefined}
                              >
                                {claimed
                                  ? t("rewardDelivered")
                                  : reached && !active
                                    ? t("milestoneClosed")
                                    : reached && !verifyDiscord
                                      ? t("rewardDelivering")
                                      : christmas("locked")}
                              </span>
                            )}
                          </li>
                        );
                      })}
                    </ol>
                    {active &&
                      event.discordVerified === false &&
                      event.total * 2 >= event.goal && (
                        <Link
                          className="yk-christmas-button"
                          href={verifyChristmasDiscordUrl}
                        >
                          {christmas("verifyDiscord")}
                        </Link>
                      )}
                  </section>
                  {active && (
                    <div id="christmas-donation">
                      <form
                        className="yk-tree-donate"
                        onSubmit={async submit => {
                          submit.preventDefault();
                          if (
                            canDonate &&
                            (await onAction("donate", donation))
                          ) {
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
                              {christmas("walletAmount", {
                                amount: karas(preset)
                              })}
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
                              onChange={change =>
                                setAmount(change.target.value)
                              }
                            />
                          </label>
                          <button
                            type="submit"
                            className="yk-tree-donate-button"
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
                    </div>
                  )}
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
                          <span className="yk-tree-status">
                            {t("rankingFinal")}
                          </span>
                        )}
                        {board.myPlace && (
                          <span className="yk-tree-status">
                            {t("myRank", { rank: board.myPlace })}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <p className="yk-tree-ranking-caption yk-tree-ranking-prize">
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
                      const donor = ranking.find(
                        row => row.place === index + 1
                      );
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
      </div>

      <TreeChatPanel contributed={contributed} active={active} />
      <section
        className="yk-auction-history yk-tree-activity"
        aria-labelledby="tree-recent-title"
      >
        <div className="yk-tree-activity-heading">
          <h3 id="tree-recent-title" className="yk-section-title">
            {t("recentTitle")}
          </h3>
          {donations.length > 0 && (
            <span>{t("recentCount", { count: donations.length })}</span>
          )}
        </div>
        {donations.length ? (
          <ol
            className="yk-auction-history-list"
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

"use client";

import { FinishIcon, LoginFinish } from "./login-finish";
import { LoginBanner, isLoginBanner } from "./login-banner";
import Image from "next/image";
import Link from "next/link";
import { goldPackUrl } from "@/lib/data/christmas-event";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Avatar } from "@/components/ui";
import { isLoginTitle, LoginInsignia, LoginTitle } from "./login-title";
import { StyledPlayerName } from "./styled-player-name";
import { equippedFrame, FramedAvatar, LoginFrame } from "./login-frames";
import {
  GOLD_BOOSTER_IMAGE,
  invocationBackImage,
  isLoginBack
} from "@/lib/ui/booster-opening-document";

export type Prize = {
  karas: number;
  regular?: number;
  packs: number;
  title?: string | null;
};
export type Milestone = Prize & { days: number; items: string[] };
export type DayGift = Prize & {
  day: number;
  regular: number;
  items: string[];
  featured: boolean;
};
export type LegacyState = {
  rewards: DayGift[];
  milestones: Milestone[];
  worn: string[];
  serials: Record<string, number | null>;
  total: number;
  claimed: boolean;
  goldAvailable: boolean;
  goldDays?: number[];
};

export function GoldReward() {
  return (
    <Image
      className="legacy-gold-pack"
      src={GOLD_BOOSTER_IMAGE}
      width={941}
      height={1672}
      alt=""
      draggable={false}
      unoptimized
    />
  );
}

export function RewardPack({ regular = false }: { regular?: boolean }) {
  return (
    <Image
      src={
        regular
          ? "/assets/chrome-regular-booster-v1.png"
          : "/assets/chrome-decision-booster-v1.png"
      }
      alt=""
      width={85}
      height={151}
      unoptimized
    />
  );
}

function LegacyArt({
  item,
  serial,
  pseudo,
  avatar
}: {
  item: string;
  serial?: number | null;
  pseudo: string;
  avatar?: string | null;
}) {
  const t = useTranslations("dailyLogin");
  if (item === "gold_pack") return <GoldReward />;
  if (item === "immortal")
    return (
      <div className="legacy-edition" data-edition={item}>
        <Image
          src={"/assets/legacy/" + item + ".png"}
          alt={t(item)}
          width={280}
          height={420}
          unoptimized
        />
        <strong>LR</strong>
        <div>
          <small>YOKKAI LEGACY</small>
          <b>{t(item)}</b>
          <span>
            {serial ? "#" + String(serial).padStart(3, "0") : t("preview")}
          </span>
        </div>
      </div>
    );
  if (isLoginBack(item))
    return (
      <Image
        className="legacy-back"
        src={invocationBackImage(item)}
        width={500}
        height={700}
        alt={t(item)}
        unoptimized
      />
    );
  if (item === "comet" || item === "prism")
    return (
      <div className="legacy-sample" data-effect={item}>
        <Image
          src={
            item === "comet"
              ? "/assets/premium-examples/bbdou-card-8.png"
              : "/assets/premium-examples/bbdou-card-1.png"
          }
          alt=""
          width={240}
          height={360}
          unoptimized
        />
        <LoginFinish effect={item} />
      </div>
    );
  if (item === "supernova")
    return (
      <div className="legacy-opening">
        <RewardPack />
      </div>
    );
  if (isLoginBanner(item))
    return (
      <div className="legacy-banner-preview">
        <LoginBanner item={item} />
        <div>
          <Avatar size={36} name={pseudo} image={avatar ?? undefined} />
          <strong>{pseudo}</strong>
        </div>
      </div>
    );
  return (
    <div className="legacy-person" data-legacy={item}>
      <div className="legacy-cover" />
      <div className="legacy-face">
        <Avatar size={78} name={pseudo} image={avatar ?? undefined} />
      </div>
      <strong className={item === "gilded" ? "legacy-gold" : ""}>
        {pseudo}
      </strong>
    </div>
  );
}

function RewardArt({ prize }: { prize: Prize }) {
  return (
    <div className="legacy-bundle" aria-hidden="true">
      {prize.regular ? <RewardPack regular /> : null}
      {prize.packs ? <RewardPack /> : null}
      {prize.karas > 0 && (
        <svg>
          <use href="#daily-gem" />
        </svg>
      )}
    </div>
  );
}

export function LegacyGallery({
  calendar,
  initialDay,
  onBack,
  onClose,
  act,
  busy,
  label,
  equipTitle,
  pseudo,
  avatar,
  celebrate
}: {
  calendar: LegacyState;
  initialDay: number;
  onBack: () => void;
  onClose: () => void;
  act: (item: string, mode: "wear" | "remove") => void;
  busy: boolean;
  label: (reward: Prize) => string;
  equipTitle: (title: string) => ReactNode;
  pseudo: string;
  avatar?: string | null;
  celebrate: boolean;
}) {
  const t = useTranslations("dailyLogin");
  const names = useTranslations("playerTitles.names");
  const christmas = useTranslations("christmas");
  const [day, setDay] = useState(initialDay);
  const [selected, setSelected] = useState(0);
  const [binder, setBinder] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const milestone = calendar.milestones.find(m => m.days === day);
  const items = milestone?.items ?? [];
  const tabs = binder ? items.filter(id => id === "immortal") : items;
  const titleId =
    !binder && isLoginTitle(milestone?.title) ? milestone.title : null;
  const previewTitle = selected === tabs.length ? titleId : null;
  const item = tabs[selected];
  const frame = item && equippedFrame([item]);
  const isCard = item === "immortal";
  const isGold = item === "gold_pack";
  const isCardEffect = item === "comet" || item === "prism";
  const unlocked = calendar.total >= day;
  const worn = !!item && calendar.worn.includes(item);
  function choose(n: number) {
    setDay(n);
    setSelected(0);
  }
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    root.closest("dialog")?.scrollTo({ top: 0 });
    const list = root.querySelector<HTMLElement>(".legacy-list");
    const active = list?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!list || !active) return;
    const centerActive = () => {
      list.scrollTop =
        active.offsetTop - (list.clientHeight - active.clientHeight) / 2;
      list.scrollLeft =
        active.offsetLeft - (list.clientWidth - active.clientWidth) / 2;
    };
    centerActive();
    const observer = new ResizeObserver(centerActive);
    observer.observe(list);
    return () => observer.disconnect();
  }, [day, binder]);
  const cards = calendar.milestones.filter(m => m.items.includes("immortal"));
  return (
    <div className="legacy-gallery" ref={ref}>
      <div className="legacy-head">
        <button type="button" onClick={onBack}>
          <span aria-hidden="true">‹</span>
          {t("back")}
        </button>
        {cards.length > 0 && (
          <button
            type="button"
            className="legacy-tab"
            aria-pressed={binder}
            onClick={() => {
              choose(
                !binder
                  ? (cards.find(c => c.days === day)?.days ?? cards[0].days)
                  : day
              );
              setBinder(!binder);
            }}
          >
            {t(binder ? "backRewards" : "binder")}
          </button>
        )}
      </div>
      <div className="legacy-layout">
        <div className="legacy-menu">
          <h2>{t(binder ? "binder" : "gallery")}</h2>
          <p className="legacy-count">
            {t("lifetime", { count: calendar.total })}
          </p>
          <div className="legacy-list">
            {(binder ? cards : calendar.milestones).map(m => {
              const lead = binder
                ? m.items.find(id => id === "immortal")
                : m.items[0];
              const icon = lead && equippedFrame([lead]);
              const owned = calendar.total >= m.days;
              return (
                <button
                  type="button"
                  key={m.days}
                  onClick={() => choose(m.days)}
                  aria-pressed={m.days === day}
                >
                  <span
                    className="legacy-mini"
                    data-item={lead || "gem"}
                    aria-hidden="true"
                  >
                    {icon ? (
                      <span className="frame-sample">
                        <LoginFrame {...icon} still />
                      </span>
                    ) : isLoginBanner(lead) ? (
                      <LoginBanner item={lead} still />
                    ) : lead === "comet" || lead === "prism" ? (
                      <FinishIcon item={lead} />
                    ) : isLoginBack(lead) ? (
                      <Image
                        src={invocationBackImage(lead)}
                        width={30}
                        height={42}
                        alt=""
                        unoptimized
                      />
                    ) : lead === "gold_pack" ? (
                      <GoldReward />
                    ) : lead === "immortal" ? (
                      <Image
                        src={"/assets/legacy/" + lead + ".png"}
                        width={40}
                        height={56}
                        unoptimized
                        alt=""
                      />
                    ) : (
                      <svg>
                        <use href={lead ? "#daily-star" : "#daily-gem"} />
                      </svg>
                    )}
                  </span>
                  <span>
                    <small>{t("day", { n: m.days })}</small>
                    <b>{lead ? t(lead) : label(m)}</b>
                    {!binder && isLoginTitle(m.title) && (
                      <LoginTitle id={m.title}>{names(m.title)}</LoginTitle>
                    )}
                  </span>
                  {owned ? (
                    <span className="legacy-owned" aria-label={t("owned")}>
                      ✓
                    </span>
                  ) : (
                    <svg
                      className="icon"
                      viewBox="0 0 24 24"
                      aria-label={t("locked")}
                    >
                      <rect x="5" y="10" width="14" height="11" rx="3" />
                      <path d="M8 10V7a4 4 0 018 0v3" />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
        <div className="legacy-detail" aria-live="polite">
          <div
            className="legacy-spotlight"
            data-frames={!!frame}
            key={day + "-" + selected}
            data-rare={isCard || isGold}
            data-celebrate={celebrate && day === initialDay}
          >
            <span className="legacy-day">{t("day", { n: day })}</span>
            <span className="legacy-state" data-owned={unlocked}>
              {celebrate && day === initialDay
                ? t("newReward")
                : unlocked
                  ? t("owned")
                  : !calendar.claimed && day === calendar.total + 1
                    ? t("availableNow")
                    : t("daysLeft", { count: day - calendar.total })}
            </span>
            {previewTitle ? (
              <div className="legacy-title-preview">
                <LoginInsignia id={previewTitle} />
                <div>
                  <Avatar
                    size={54}
                    name={pseudo}
                    image={avatar ?? undefined}
                    legacy={calendar.worn}
                  />
                  <div>
                    <LoginTitle id={previewTitle}>
                      {names(previewTitle)}
                    </LoginTitle>
                    <strong>
                      <StyledPlayerName
                        name={pseudo}
                        cosmetics={{
                          active: false,
                          style: {},
                          legacy: calendar.worn
                        }}
                      />
                    </strong>
                  </div>
                </div>
              </div>
            ) : frame ? (
              <FramedAvatar
                key={item}
                {...frame}
                pseudo={pseudo}
                avatar={avatar}
              />
            ) : item ? (
              <LegacyArt
                item={item}
                pseudo={pseudo}
                avatar={avatar}
                serial={calendar.serials[item]}
              />
            ) : (
              milestone && <RewardArt prize={milestone} />
            )}
          </div>
          <div className="legacy-notes">
            {(tabs.length > 1 || titleId) && !binder && (
              <div className="legacy-switch">
                {tabs.map((id, i) => (
                  <button
                    type="button"
                    key={id}
                    onClick={() => setSelected(i)}
                    aria-pressed={selected === i}
                  >
                    {t(id)}
                  </button>
                ))}
                {titleId && (
                  <button
                    type="button"
                    onClick={() => setSelected(tabs.length)}
                    aria-pressed={!!previewTitle}
                  >
                    <LoginInsignia id={titleId} /> {t("titleTab")}
                  </button>
                )}
              </div>
            )}
            <h3>
              {previewTitle
                ? names(previewTitle)
                : item
                  ? t(item)
                  : milestone && label(milestone)}
            </h3>
            {frame ? (
              <p>{t(unlocked ? "frameOwned" : "framePreview", { day })}</p>
            ) : (
              item && <p>{t(item + "Desc")}</p>
            )}
            {isCard && <p>{t("binderInfo")}</p>}
            {unlocked &&
              isGold &&
              ((calendar.goldDays?.includes(day) ?? calendar.goldAvailable) ? (
                <Link
                  className="legacy-equip legacy-open-gold"
                  href={goldPackUrl}
                  onClick={onClose}
                >
                  {christmas("goToGoldPack")} →
                </Link>
              ) : (
                <p>{t("goldOpened")}</p>
              ))}
            {unlocked && isCardEffect && (
              <Link
                className="legacy-equip"
                href="/collection"
                onClick={onClose}
              >
                {t("goToCollection")} →
              </Link>
            )}
            {unlocked && item && !isCard && !isGold && !isCardEffect && (
              <button
                type="button"
                className="legacy-equip"
                disabled={busy}
                onClick={() => act(item, worn ? "remove" : "wear")}
              >
                {worn
                  ? "✓ " + t("equipped") + " · " + t("remove")
                  : frame
                    ? t("wearFrame")
                    : t("wear")}
              </button>
            )}
            {!binder && (
              <div className="legacy-breakdown">
                {(item || previewTitle) && milestone && label(milestone) && (
                  <div>
                    <span>{t("extraPrize")}</span>
                    <b>{label(milestone)}</b>
                  </div>
                )}
                {milestone?.title && (
                  <div>
                    <LoginTitle id={milestone.title}>
                      {t("titleLabel", { name: names(milestone.title) })}
                    </LoginTitle>
                    {unlocked && equipTitle(milestone.title)}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {!binder && <p className="legacy-help">{t("rules")}</p>}
    </div>
  );
}

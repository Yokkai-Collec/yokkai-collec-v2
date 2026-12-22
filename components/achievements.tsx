"use client";

import { useTranslations, useFormatter } from "next-intl";
import { gameErrorKey } from "@/i18n/game-messages";
import { useEffect, useState, type ReactNode } from "react";
import {
  claimCatalogueAchievement,
  claimAchievementUpgrade,
  getAchievementCatalogue
} from "@/lib/data/achievement-catalogue";
import { GoalIcon } from "@/components/goal-icon";
import { MissionsPanel } from "@/components/missions";
import { Topbar } from "@/components/topbar";
import { Button, Karas, StatusPill, Toast } from "@/components/ui";
import { getGameInfo } from "@/lib/data/cards";
import type { Achievement } from "@/lib/data/achievements";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";
import { markProgressNotificationsRead } from "@/lib/data/notifications";
import { invalidateSocialUnread } from "@/lib/data/social-unread";

export function AchievementCard({
  item,
  busy = false,
  hidden: collapsed = false,
  onClaim
}: {
  item: Achievement;
  busy?: boolean;
  hidden?: boolean;
  onClaim: (item: Achievement) => Promise<void> | void;
}) {
  const t = useTranslations("achievementUi");
  const fmt = useFormatter();
  const catalog = useTranslations("achievementCatalog");
  const hidden = item.secret && !item.completedAt;
  const familyTitle =
    item.family && catalog.has(`${item.family}.title`)
      ? catalog(`${item.family}.title`)
      : null;
  const familyDescription =
    item.family && catalog.has(`${item.family}.description`)
      ? catalog(`${item.family}.description`, { target: item.conditionValue })
      : null;
  const titleKey = `title${item.id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
  const descriptionKey = `description${item.id.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
  const title = hidden
    ? t("secretTitle")
    : (familyTitle ?? (t.has(titleKey) ? t(titleKey) : item.title));
  const description = hidden
    ? t("secretDescription")
    : (familyDescription ??
      (t.has(descriptionKey) ? t(descriptionKey) : item.description));
  const state = item.claimedAt
    ? "claimed"
    : item.completedAt
      ? "completed"
      : "progress";
  const percent = Math.min(
    100,
    item.progressTarget ? (item.progressCurrent / item.progressTarget) * 100 : 0
  );
  return (
    <article
      id={item.id}
      hidden={collapsed}
      className={`yk-achievement-card is-${state}`}
      data-section={item.section}
    >
      <header>
        <span className="yk-achievement-icon" aria-hidden="true">
          <GoalIcon
            kind={
              hidden
                ? "secret"
                : state === "claimed"
                  ? "check"
                  : (item.section ?? "trophy")
            }
          />
        </span>
        <div>
          {item.family && item.conditionCategory && (
            <p className="eyebrow">{item.conditionCategory}</p>
          )}
          <div className="yk-achievement-title">
            <h2>{title}</h2>
            {state === "claimed" && (
              <span className="sr-only">{t("claimed")}</span>
            )}
          </div>
          <p>{description}</p>
        </div>
      </header>
      <div className="yk-achievement-progress">
        <div>
          <span>
            {item.family
              ? t("numericProgress", {
                  current: item.progressCurrent,
                  target: item.progressTarget
                })
              : t("progressText", {
                  current: fmt.number(item.progressCurrent),
                  target: fmt.number(item.progressTarget),
                  count: item.progressTarget,
                  kind: item.conditionType,
                  label: item.progressLabel ?? "",
                  hasLabel: item.progressLabel ? "yes" : "no"
                })}
          </span>
          <strong>{fmt.number(Math.round(percent))}%</strong>
        </div>
        <div
          className="yk-achievement-track"
          role="progressbar"
          aria-label={t("progressFor", { title })}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(percent)}
        >
          <i
            style={
              { "--achievement-progress": `${percent}%` } as React.CSSProperties
            }
          />
        </div>
      </div>
      <footer>
        <span>
          {t("reward")} <Karas amount={item.karasReward} />
        </span>
        {item.upgradeReward ? (
          <Button disabled={busy} onClick={() => void onClaim(item)}>
            {t("upgrade", { amount: item.upgradeReward })}
          </Button>
        ) : item.locked ? (
          <StatusPill tone="info">{t("proLocked")}</StatusPill>
        ) : state === "completed" ? (
          <button
            type="button"
            className="yk-claim-area"
            disabled={busy}
            aria-label={
              busy
                ? t("claiming")
                : t("claim", { amount: fmt.number(item.karasReward) })
            }
            onClick={() => void onClaim(item)}
          >
            <span>
              <GoalIcon kind="gift" />
              {busy ? t("claiming") : t("ready")}
            </span>
          </button>
        ) : state === "claimed" ? (
          <span className="yk-received">{t("claimed")}</span>
        ) : (
          <span className="yk-achievement-pending">
            {t("remaining", {
              amount: fmt.number(
                Math.max(0, item.progressTarget - item.progressCurrent)
              )
            })}
          </span>
        )}
      </footer>
    </article>
  );
}

function AchievementFamily({
  tiers,
  next,
  focusedId,
  busyId,
  onClaim
}: {
  tiers: Achievement[];
  next: Achievement;
  focusedId?: string;
  busyId?: string | null;
  onClaim: (item: Achievement) => Promise<void> | void;
}) {
  const t = useTranslations("achievementUi");
  // Until the player browses, the card follows the next tier to play or claim.
  const [picked, setPicked] = useState<string | null>(null);
  const found = tiers.findIndex(item => item.id === (picked ?? focusedId));
  const index = found >= 0 ? found : tiers.indexOf(next);
  return (
    <div
      className={`yk-achievement-family${tiers.length > 1 ? " has-tiers" : ""}`}
    >
      {tiers.map((item, position) => (
        <AchievementCard
          key={item.id}
          item={item}
          hidden={position !== index}
          busy={busyId === item.id}
          onClaim={onClaim}
        />
      ))}
      {tiers.length > 1 && (
        <div className="yk-achievement-tiers">
          <button
            type="button"
            aria-label={t("previousTier")}
            disabled={index === 0}
            onClick={() => setPicked(tiers[index - 1].id)}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <span
            role="status"
            aria-label={t("tierPositionLabel", {
              current: index + 1,
              total: tiers.length
            })}
          >
            {t("tierPosition", { current: index + 1, total: tiers.length })}
          </span>
          <button
            type="button"
            aria-label={t("nextTier")}
            disabled={index === tiers.length - 1}
            onClick={() => setPicked(tiers[index + 1].id)}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      )}
    </div>
  );
}

const claimable = (item: Achievement) =>
  Boolean(
    item.upgradeReward || (item.completedAt && !item.claimedAt && !item.locked)
  );

export function AchievementHeader({ items }: { items: Achievement[] }) {
  const t = useTranslations("achievementUi");
  const fmt = useFormatter();
  const unlocked = items.filter(item => item.completedAt).length;
  const percent = items.length
    ? Math.round((unlocked / items.length) * 100)
    : 0;
  return (
    <header className="yk-goals-heading">
      <div>
        <p className="eyebrow">{t("journey")}</p>
        <h1 className="yk-title">{t("pageTitle")}</h1>
      </div>
      {items.length > 0 && (
        <a className="yk-goals-summary" href="#achievements">
          <span>
            <strong>
              {fmt.number(unlocked)} / {fmt.number(items.length)}
            </strong>{" "}
            {t("unlocked")}
          </span>
          <span className="yk-goals-meter">{percent}%</span>
          <GoalIcon kind="down" />
          <span className="yk-achievement-global-track" aria-hidden="true">
            <i
              style={
                {
                  "--achievement-progress": percent + "%"
                } as React.CSSProperties
              }
            />
          </span>
        </a>
      )}
    </header>
  );
}
export function AchievementsGallery({
  items,
  busyId,
  focusedId,
  onClaim
}: {
  items: Achievement[];
  busyId?: string | null;
  focusedId?: string;
  onClaim: (item: Achievement) => Promise<void> | void;
}) {
  const t = useTranslations("achievementUi");
  const [section, setSection] = useState("all");
  const ready = items.filter(claimable).length;
  const readyOnly = section === "ready" && ready > 0;
  const activeSection = section === "ready" && !ready ? "all" : section;
  const sections = [
    ...new Set(
      items
        .map(item => item.section)
        .filter((value): value is string => Boolean(value))
    )
  ];
  const groups = new Map<string, Achievement[]>();
  for (const item of items) {
    if (!readyOnly && activeSection !== "all" && item.section !== activeSection)
      continue;
    const key =
      item.family && item.family !== "secret"
        ? `${item.family}:${item.conditionCategory ?? ""}`
        : item.id;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  // Rewards to claim first, fully claimed families last.
  const rank = (item: Achievement) =>
    claimable(item) ? 0 : item.completedAt ? 2 : 1;
  const families = [...groups.entries()]
    .map(([key, tiers]) => {
      const ordered = [...tiers].sort(
        (a, b) => a.conditionValue - b.conditionValue
      );
      const next =
        ordered.find(claimable) ??
        ordered.find(item => item.completedAt && !item.claimedAt) ??
        ordered.find(item => !item.completedAt) ??
        ordered[ordered.length - 1];
      return { key, next, tiers: ordered };
    })
    .filter(({ next }) => !readyOnly || claimable(next))
    .sort((a, b) => rank(a.next) - rank(b.next));

  return (
    <>
      <div className="yk-gallery-heading" id="achievements">
        <h2>
          <GoalIcon kind="trophy" />
          {t("achievements")}
        </h2>
        {ready > 0 && (
          <button
            type="button"
            aria-pressed={readyOnly}
            onClick={() => setSection(readyOnly ? "all" : "ready")}
          >
            <GoalIcon kind="gift" />
            {t("readyCount", { count: ready })}
          </button>
        )}
      </div>
      <div className="yk-achievement-filters" aria-label={t("achievements")}>
        {["all", ...sections].map(value => (
          <Button
            key={value}
            variant="secondary"
            aria-pressed={activeSection === value}
            onClick={() => setSection(value)}
          >
            {t(value === "all" ? "allSections" : `section${value}`)}
          </Button>
        ))}
      </div>
      <section aria-label={t("achievements")} className="yk-achievement-grid">
        {families.map(({ key, next, tiers }) => (
          <AchievementFamily
            key={activeSection + ":" + key}
            next={next}
            tiers={tiers}
            focusedId={readyOnly ? undefined : focusedId}
            busyId={busyId}
            onClaim={onClaim}
          />
        ))}
      </section>
    </>
  );
}

export function AchievementsPage({ account }: { account?: ReactNode }) {
  const t = useTranslations("achievementUi");
  const fmt = useFormatter();
  const rootT = useTranslations();
  const [items, setItems] = useState<Achievement[]>([]);
  const [name, setName] = useState<string>();
  const [balance, setBalance] = useState<number>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [focusedId, setFocusedId] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribePlayerSnapshotInvalidation(scopes => {
      if (scopes.includes("balance")) {
        void getAchievementCatalogue().then(
          next => {
            if (active) setItems(next);
          },
          () => undefined
        );
        void getGameInfo().then(
          game => {
            if (active) setBalance(game.karasBalance);
          },
          () => undefined
        );
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([getAchievementCatalogue(), getGameInfo()]).then(
      ([achievements, game]) => {
        if (!active) return;
        const hash = window.location.hash.slice(1);
        // Achievement IDs are slugs. Unrelated or malformed hashes can be ignored.
        setFocusedId(/^[a-z\d-]+$/i.test(hash) ? hash : undefined);
        setItems(achievements);
        setName(game.user.name);
        setBalance(game.karasBalance);
        setError("");
        setLoaded(true);
      },
      reason => {
        if (active) setError(gameErrorKey(reason, "achievementUi.loadError"));
      }
    );
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    if (!loaded) return;
    if (focusedId)
      document.getElementById(focusedId)?.scrollIntoView({ block: "center" });
    void markProgressNotificationsRead().then(invalidateSocialUnread, () => {});
  }, [loaded, focusedId]);
  async function claim(item: Achievement) {
    if (busy) return;
    setBusy(item.id);
    setError("");
    try {
      const result = await (item.upgradeReward
        ? claimAchievementUpgrade(item.id)
        : claimCatalogueAchievement(item.id));
      setBalance(result.balance);
      setItems(current =>
        current.map(entry =>
          entry.id === item.id
            ? {
                ...entry,
                claimedAt: entry.claimedAt ?? result.claimedAt,
                upgradeReward: 0
              }
            : entry
        )
      );
      setToast(t("rewardClaimed", { amount: fmt.number(result.reward) }));
    } catch (reason) {
      setError(gameErrorKey(reason, "achievementUi.claimError"));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div className="w-full">
      <Topbar
        view="achievements"
        account={account}
        name={name}
        karas={balance}
      />
      <main id="main-content" className="yk-goals-page">
        <AchievementHeader items={items} />
        <MissionsPanel />
        {error && (
          <p role="alert" className="yk-social-alert mt-6">
            {rootT(error)}
          </p>
        )}
        {!items.length && !error ? (
          <p role="status" className="mt-10 text-sm text-ink-2">
            {t("loading")}
          </p>
        ) : (
          <AchievementsGallery
            items={items}
            busyId={busy}
            focusedId={focusedId}
            onClaim={claim}
          />
        )}
      </main>
      <Toast message={toast} onDismiss={() => setToast("")} />
    </div>
  );
}

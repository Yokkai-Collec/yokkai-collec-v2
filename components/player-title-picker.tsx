"use client";

import { useCompletionTitles } from "@/components/completion-titles";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { markPlayerTitlesSeen } from "@/lib/data/profile";
import { completionTitle } from "@/lib/ui/completion-title";
import { formatLicenseName } from "@/lib/ui/license-name";
import binders from "@/lib/ui/master-title-binders.json";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import {
  isLoginTitle,
  loginTitles,
  LoginTitle
} from "@/components/login-title";

const starters = ["collector", "reseller", "explorer"];
const milestones: Record<string, number> = {
  unlucky: 1,
  very_unlucky: 3,
  super_unlucky: 5
};
const podium: Record<string, string> = {
  christmas_tree_gold: "gold",
  christmas_tree_silver: "silver",
  christmas_tree_bronze: "bronze"
};
// Each entry contains the display name followed by all matching binder categories.
const masters: Record<string, string[]> = binders;
const sources = [
  "starterTitles",
  "achievements",
  "events",
  "exclusive",
  "categoryTitles",
  "completions",
  "masters"
];
const categories = Array.from(
  new Set(Object.values(masters).flatMap(([, ...keys]) => keys))
);
const categoryNames: Record<string, string> = {
  "ANIME/MANGA": "animeManga",
  "DISNEY CHANNEL": "disneyChannel",
  "INTERNET PERSONALITY": "internet",
  SERIE: "series",
  "VIDEO GAMES": "games"
};
function groups(id: string) {
  if (isLoginTitle(id)) return ["exclusive"];
  if (masters[id]) return ["masters", ...masters[id].slice(1)];
  if (id === "bbw_ceo" || id === "prestige_pioneer") return ["exclusive"];
  if (starters.includes(id)) return ["starterTitles"];
  return [milestones[id] ? "achievements" : "events"];
}
const baseIds = [
  ...starters,
  ...Object.keys(milestones),
  "recruiter",
  "prestige_pioneer",
  "bbw_ceo",
  ...Object.keys(loginTitles),
  ...Object.keys(podium),
  ...Object.keys(masters)
];
const filters = ["all", "owned", "locked"] as const;
const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function PlayerTitlePicker({
  active,
  titleId = "collector",
  unlockedTitleIds,
  unseenTitleIds = [],
  markSeen = markPlayerTitlesSeen,
  onSeen,
  disabled = false,
  onChange
}: {
  active: boolean;
  titleId?: string;
  unlockedTitleIds: string[];
  unseenTitleIds?: string[];
  markSeen?: typeof markPlayerTitlesSeen;
  onSeen?: (titleIds: string[]) => void;
  disabled?: boolean;
  onChange: (titleId: string) => void;
}) {
  const t = useTranslations("playerTitles");
  const names = useTranslations("playerTitles.names");
  const c = useTranslations("playerTitles.catalog");
  const [query, setQuery] = useState("");
  const params = useSearchParams();
  const [category, setCategory] = useState(
    params.get("titles") === "categories"
      ? "categoryTitles"
      : params.get("titles") === "completions"
        ? "completions"
        : ""
  );
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const [error, setError] = useState(false);
  const [seeing, setSeeing] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const owned = useMemo(() => new Set(unlockedTitleIds), [unlockedTitleIds]);
  const completions = useCompletionTitles();
  const ids = useMemo(
    () => [
      ...baseIds,
      ...Object.keys(completions)
        .filter(id => completions[id].active || owned.has(id))
        .sort((a, b) => completions[a].name.localeCompare(completions[b].name))
    ],
    [completions, owned]
  );
  const fresh = unseenTitleIds.filter(id => owned.has(id) && ids.includes(id));
  // Keep the grid still while trying titles on, even after the badge is cleared.
  const [pinned] = useState(() => new Set([titleId, ...unseenTitleIds]));
  const catalog = useMemo(() => {
    function condition(id: string, keys: string[]) {
      if (isLoginTitle(id))
        return c("loginDays", { count: loginTitles[id].day });
      if (id === "prestige_pioneer") return c("pioneer");
      if (id.startsWith("full_category_")) {
        const key = "categories." + keys[1];
        return c("finishCategory", {
          category: c.has(key) ? c(key) : completions[id].name
        });
      }
      if (completions[id]) {
        const name = formatLicenseName(completions[id].name);
        const binder =
          name === "Akira"
            ? c(keys.includes("film") ? "film" : "anime", { binder: name })
            : name;
        return c("completion", { binder });
      }
      if (masters[id]) {
        const binder =
          id === "master_akira_film"
            ? c("film", { binder: masters[id][0] })
            : id === "master_akira_anime"
              ? c("anime", { binder: masters[id][0] })
              : formatLicenseName(masters[id][0]);
        return c("master", { binder });
      }
      if (id === "bbw_ceo") return c("reserved");
      if (milestones[id]) return c("pity", { count: milestones[id] });
      if (podium[id]) return c("christmas", { place: c(podium[id]) });
      return id === "recruiter" ? c("recruiter") : c("starter");
    }
    const priority = (id: string) =>
      !owned.has(id) ? 2 : pinned.has(id) ? 0 : 1;
    return ids
      .map(id => {
        const full = completions[id];
        const keys = full
          ? [
              id.startsWith("full_category_")
                ? "categoryTitles"
                : "completions",
              ...full.categories.map(
                key =>
                  categoryNames[key] ??
                  (categories.includes(key) ? key : key.toLowerCase())
              )
            ]
          : groups(id);
        const name = full
          ? completionTitle(id, full.name, names)
          : t("names." + id);
        const hint = condition(id, keys);
        const alias =
          (full?.name ?? masters[id]?.[0])?.replace("JUJUTSU KAISEN", "JJK") ??
          "";
        return {
          id,
          name,
          hint,
          categories: keys,
          terms: normalize([name, hint, alias].join(" "))
        };
      })
      .sort((a, b) => priority(a.id) - priority(b.id));
  }, [c, t, names, owned, pinned, completions, ids]);
  const words = normalize(query).split(" ");
  const results = catalog.filter(
    row =>
      (filter === "all" || owned.has(row.id) === (filter === "owned")) &&
      (!category || row.categories.includes(category)) &&
      words.every(word => row.terms.includes(word))
  );
  const matching = catalog.filter(
    row => !category || row.categories.includes(category)
  );
  const count = matching.filter(row => owned.has(row.id)).length;
  const byCategory = categories
    .map(value => ({ value, label: c("categories." + value) }))
    .sort((a, b) => a.label.localeCompare(b.label));
  async function acknowledge() {
    if (seeing || !fresh.length) return;
    setSeeing(true);
    setError(false);
    try {
      await markSeen(fresh);
      onSeen?.(fresh);
    } catch {
      setError(true);
    } finally {
      setSeeing(false);
    }
  }
  const batch = fresh.join(",");
  const attempted = useRef("");
  const acknowledgeOnOpen = useEffectEvent(acknowledge);
  useEffect(() => {
    if (!active || !batch) {
      attempted.current = "";
      return;
    }
    if (disabled || seeing || attempted.current === batch) return;
    attempted.current = batch;
    void acknowledgeOnOpen();
  }, [active, batch, disabled, seeing]);

  return (
    <section className="yk-player-title-picker" aria-label={t("label")}>
      <div className="yk-title-tools">
        <label className="yk-title-search">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="7" />
            <path d="m16 16 5 5" />
          </svg>
          <input
            type="search"
            value={query}
            placeholder={c("search")}
            aria-label={c("search")}
            onChange={event => {
              setQuery(event.target.value);
              list.current?.scrollTo(0, 0);
            }}
          />
        </label>
        <select
          className="yk-title-category"
          aria-label={c("category")}
          value={category}
          onChange={event => {
            setCategory(event.target.value);
            list.current?.scrollTo(0, 0);
          }}
        >
          <option value="">{c("category")}</option>
          <optgroup label={c("source")}>
            {sources.map(value => (
              <option key={value} value={value}>
                {c(value)}
              </option>
            ))}
          </optgroup>
          <optgroup label={c("byBinder")}>
            {byCategory.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </optgroup>
        </select>
        <span
          className="yk-title-count"
          title={c("progress", { owned: count, total: matching.length })}
        >
          <span className="sr-only">
            {c("progress", { owned: count, total: matching.length })}
          </span>
          <span aria-hidden="true">
            {c("count", { owned: count, total: matching.length })}
          </span>
        </span>
      </div>
      <div className="yk-title-filters">
        {filters.map(key => (
          <button
            type="button"
            key={key}
            aria-pressed={filter === key}
            onClick={() => {
              setFilter(key);
              list.current?.scrollTo(0, 0);
            }}
          >
            {c(key)}
          </button>
        ))}
        {error && fresh.length > 0 && (
          <button
            className="yk-title-seen"
            title={c("markSeen")}
            aria-label={c("markSeen")}
            type="button"
            disabled={seeing || disabled}
            onClick={() => void acknowledge()}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m2 12 5 5L17 7M10 15l2 2L22 7" />
            </svg>
            <span>{c("markSeen")}</span>
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t("seenFailed")}
        </p>
      )}
      <span className="sr-only" role="status">
        {c("results", { count: results.length })}
      </span>
      <div
        className="yk-title-list"
        ref={list}
        role="group"
        aria-label={c(filter)}
        tabIndex={0}
      >
        {results.map(({ id, name, hint }) => {
          const locked = !owned.has(id);
          const active = titleId === id && !locked;
          return (
            <button
              key={id}
              type="button"
              data-title-id={id}
              data-locked={locked}
              aria-pressed={active}
              disabled={disabled || locked}
              onClick={() => onChange(id)}
            >
              <span className="yk-title-name">
                {locked ? (
                  <svg
                    viewBox="0 0 24 24"
                    width="16"
                    height="16"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    fill="none"
                    aria-hidden="true"
                  >
                    <rect x="5" y="10" width="14" height="11" rx="3" />
                    <path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" />
                  </svg>
                ) : isLoginTitle(id) ? null : masters[id] ? (
                  <PrestigeEmblem stage={3} />
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.65"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="9" r="6.6" />
                    <path d="m8 14-1.6 7.5 5.6-3 5.6 3L16 14" />
                    <path
                      fill="currentColor"
                      stroke="none"
                      d="m12 4.5 1.2 3.2 3.4 1.3-3.4 1.2-1.2 3.2-1.2-3.2L7.4 9l3.4-1.3Z"
                    />
                  </svg>
                )}
                <strong>
                  <LoginTitle id={id}>{name}</LoginTitle>
                </strong>
                {fresh.includes(id) && <em>{c("new")}</em>}
                {active && (
                  <svg
                    className="yk-title-check"
                    viewBox="0 0 20 20"
                    width="18"
                    height="18"
                    aria-hidden="true"
                  >
                    <circle cx="10" cy="10" r="10" fill="currentColor" />
                    <path
                      d="m5.5 10 3 3 6-6"
                      fill="none"
                      stroke="#291c08"
                      strokeWidth="2"
                    />
                  </svg>
                )}
                {locked && <span className="sr-only">{c("lockedLabel")}</span>}
              </span>
              <span className="yk-title-hint">{hint}</span>
            </button>
          );
        })}
        {!results.length && (
          <div className="yk-title-empty">
            <p role="status">{c("none")}</p>
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setFilter("all");
                setCategory("");
              }}
            >
              {c("reset")}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

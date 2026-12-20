"use client";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { formatLicenseName } from "@/lib/ui/license-name";
import { binderIdentity } from "@/lib/ui/binder-identity";
import { normalizeChoiceLabel } from "@/lib/ui/select-typeahead";
import { getRankingLicenseChoices } from "@/lib/leaderboard/choices";
import type { PaniniAlbumProgress } from "@/lib/data/cards";
import ui from "./community-ranking.module.css";

type Album = PaniniAlbumProgress;
const listId = "ranking-license-options";

export function LicenseRankingChoice({
  category,
  selected,
  revision,
  onSelect
}: {
  category: string;
  selected: Album | null;
  revision: number;
  onSelect: (item: Album | null) => void;
}) {
  const t = useTranslations("communityRanking");
  const common = useTranslations();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [active, setActive] = useState(0);
  const [retry, setRetry] = useState(0);
  const [items, setItems] = useState<Album[]>([]);
  const [total, setTotal] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pendingEnter = useRef<((item: Album) => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        void getRankingLicenseChoices({
          category,
          query: query.trim(),
          page,
          pageSize: 72,
          signal: controller.signal
        })
          .then(result => {
            if (controller.signal.aborted) return;
            const term = normalizeChoiceLabel(query.trim());
            if (pendingEnter.current) {
              const submit = pendingEnter.current;
              pendingEnter.current = null;
              const match =
                result.total === 1
                  ? result.items[0]
                  : result.items.find(
                      item => normalizeChoiceLabel(item.license) === term
                    );
              if (match) {
                submit(match);
                return;
              }
            }
            setItems(previous => {
              const rows =
                page === 1 ? result.items : [...previous, ...result.items];
              const unique = [
                ...new Map(rows.map(row => [binderIdentity(row), row])).values()
              ];
              const priority = (item: Album) => {
                const label = normalizeChoiceLabel(item.license);
                return label === term ? 0 : label.startsWith(term) ? 1 : 2;
              };
              return term
                ? unique.sort((a, b) => priority(a) - priority(b))
                : unique;
            });
            setTotal(result.total);
            setState("ready");
          })
          .catch(() => {
            if (!controller.signal.aborted) {
              pendingEnter.current = null;
              setState("error");
            }
          });
      },
      page === 1 && query ? 180 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query, category, page, revision, retry]);

  const search = (text: string) => {
    pendingEnter.current = null;
    setOpen(true);
    setQuery(text);
    setActive(0);
    setPage(1);
    setItems([]);
    setTotal(0);
    setState("loading");
    if (list.current) list.current.scrollTop = 0;
  };
  const close = () => {
    pendingEnter.current = null;
    setOpen(false);
    setQuery("");
  };
  const choose = (item: Album | null) => {
    close();
    input.current?.blur();
    if (!item || !selected || binderIdentity(selected) !== binderIdentity(item))
      onSelect(item);
  };
  const more = () => {
    if (state !== "ready" || items.length >= total) return;
    setState("loading");
    setPage(p => p + 1);
  };
  const label = selected ? formatLicenseName(selected.license) : "";
  return (
    <div
      className={ui.search}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <circle cx="10.5" cy="10.5" r="7" />
        <path d="m16 16 5 5" />
      </svg>
      <input
        id="ranking-license-search"
        ref={input}
        type="text"
        role="combobox"
        autoComplete="off"
        maxLength={120}
        placeholder={label || t("licenseSearch")}
        aria-label={t("licenseSearchLabel")}
        value={open ? query : label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && items[active] ? listId + "-" + active : undefined
        }
        onFocus={() => {
          if (!open) search("");
        }}
        onClick={() => {
          if (!open) search("");
        }}
        onChange={event => search(event.target.value)}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Escape") {
            event.preventDefault();
            close();
            return;
          }
          if (event.key === "Enter" && open) {
            event.preventDefault();
            if (items[active]) choose(items[active]);
            else if (query.trim() && state === "loading")
              pendingEnter.current = choose;
            return;
          }
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          if (!open) {
            search("");
            return;
          }
          if (!items.length) return;
          const next = Math.max(
            0,
            Math.min(
              items.length - 1,
              active + (event.key === "ArrowDown" ? 1 : -1)
            )
          );
          setActive(next);
          list.current?.children[next]?.scrollIntoView({ block: "nearest" });
          if (next >= items.length - 3) more();
        }}
      />
      {(query || selected) && (
        <button
          className={ui.clear}
          type="button"
          aria-label={
            query ? common("profileUi.clearSearch") : t("showAllLicenses")
          }
          title={query ? common("profileUi.clearSearch") : t("showAllLicenses")}
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            if (query) {
              search("");
              input.current?.focus();
            } else choose(null);
          }}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          >
            <path d="m5 5 10 10M5 15 15 5" />
          </svg>
        </button>
      )}
      {open && (
        <div
          className={ui.popover}
          onMouseDown={event => event.preventDefault()}
        >
          <div
            role="listbox"
            id={listId}
            ref={list}
            aria-label={t("chooseLicense")}
            aria-busy={state === "loading"}
            onScroll={event => {
              const el = event.currentTarget;
              if (el.scrollTop + el.clientHeight >= el.scrollHeight - 96)
                more();
            }}
          >
            {items.map((item, index) => (
              <div
                role="option"
                key={binderIdentity(item)}
                id={listId + "-" + index}
                aria-selected={
                  !!selected &&
                  binderIdentity(item) === binderIdentity(selected)
                }
                data-active={index === active}
                onMouseMove={() => {
                  if (index !== active) setActive(index);
                }}
                onClick={() => choose(item)}
              >
                <span>{formatLicenseName(item.license)}</span>
                <small>{t("licenseCardCount", { count: item.total })}</small>
              </div>
            ))}
          </div>
          {state === "loading" && <p role="status">{t("selectionLoading")}</p>}
          {state === "ready" && !items.length && (
            <p role="status">{t("noLicenses")}</p>
          )}
          {state === "error" && (
            <div role="alert">
              <p>{t("selectionFailed")}</p>
              <button
                type="button"
                onClick={() => {
                  input.current?.focus();
                  setState("loading");
                  setRetry(n => n + 1);
                }}
              >
                {common("packs.tryAgain")}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

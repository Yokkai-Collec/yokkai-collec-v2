"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Modal } from "@/components/ui";
import type { BlackMarketIdleStatus } from "@/components/black-market";
import {
  GRID_CARD_IMAGE_SIZES,
  YokaiCard,
  type YokaiCardProps
} from "@/components/yokai-card";
import { matchesCardSearch } from "@/lib/ui/card-search";
import { createClient } from "@/utils/supabase/client";
import { RecoveryQueue } from "./recovery-queue";
import "@/styles/black-market.css";

type StockItem = Pick<
  YokaiCardProps,
  | "name"
  | "rarity"
  | "image"
  | "category"
  | "anime"
  | "shiny"
  | "isEvolved"
  | "firstLrCopy"
> & { instanceId: string; startingPrice?: number | null };

type Stock = {
  enabled: boolean;
  idleStatus?: BlackMarketIdleStatus;
  minDay: string;
  scheduledDay: string | null;
  automaticSelection?: boolean;
  selectedIds: string[];
  items: StockItem[];
  recoveryRuns?: {
    id: number;
    checkedAt: string;
    checkedAccounts: number;
    recoveredLR: number;
    recoveredSSR: number;
    deferredAccounts: number;
  }[];
};

const maxLots = 60;
const minPrice = 10;
const maxPrice = 2_147_483_647;

function defaultPrice(card: Pick<StockItem, "startingPrice" | "rarity">) {
  return String(card.startingPrice ?? (card.rarity === "LR" ? 1000 : 500));
}

function savedPrices(stock?: Stock) {
  const prices: Record<string, string> = {};
  for (const card of stock?.items ?? []) {
    if (stock?.selectedIds.includes(card.instanceId)) {
      prices[card.instanceId] = defaultPrice(card);
    }
  }
  return prices;
}

function validPrice(value: string) {
  const price = Number(value);
  return Number.isInteger(price) && price >= minPrice && price <= maxPrice;
}

function ReplaceLot({
  current,
  options,
  onChoose,
  onClose
}: {
  current: StockItem;
  options: StockItem[];
  onChoose: (card: StockItem) => void;
  onClose: () => void;
}) {
  const t = useTranslations("blackMarket");
  const [query, setQuery] = useState("");
  const matches = options.filter(card =>
    matchesCardSearch(query, [card.name, card.anime, card.category])
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={t("replaceLotFor", { name: current.name })}
      className="yk-black-market-replace-modal"
    >
      <p className="text-sm text-ink-2">
        {t("replaceLotHint", { rarity: current.rarity })}
      </p>
      <input
        type="search"
        className="mt-4 w-full rounded-lg border border-white/20 p-3"
        aria-label={t("searchStock")}
        placeholder={t("searchStock")}
        value={query}
        onChange={event => setQuery(event.target.value)}
      />
      {matches.length ? (
        <ul className="yk-black-market-edition-stock">
          {matches.map(card => (
            <li key={card.instanceId}>
              <button
                type="button"
                className="yk-black-market-replacement"
                aria-label={t("stockOption", {
                  name: card.name,
                  rarity: card.rarity,
                  id: card.instanceId.slice(-6)
                })}
                onClick={() => onChoose(card)}
              >
                <YokaiCard
                  {...card}
                  animated={false}
                  imageSizes={GRID_CARD_IMAGE_SIZES}
                />
                <span>{card.name}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="mt-3">
          {options.length
            ? t("noStockMatch")
            : t("noReplacement", { rarity: current.rarity })}
        </p>
      )}
    </Modal>
  );
}

export function BlackMarketAdmin({ previewStock }: { previewStock?: Stock }) {
  const t = useTranslations("blackMarket");
  const tm = useTranslations("market");
  const collection = useTranslations("collectionShared");
  const format = useFormatter();
  const [stock, setStock] = useState(previewStock);
  const [selectedIdleStatus, setSelectedIdleStatus] =
    useState<BlackMarketIdleStatus>();
  const [day, setDay] = useState(previewStock?.scheduledDay ?? "");
  const [prices, setPrices] = useState(() => savedPrices(previewStock));
  const [replacing, setReplacing] = useState<StockItem>();
  const [query, setQuery] = useState("");
  const [rarity, setRarity] = useState("");
  const [category, setCategory] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const selected = Object.keys(prices);
  const lrCount =
    stock?.items.filter(
      item => item.rarity === "LR" && Object.hasOwn(prices, item.instanceId)
    ).length ?? 0;
  const invalidPrice = Object.values(prices).some(value => !validPrice(value));
  const idleStatus = stock?.idleStatus ?? "upcoming";
  const editedIdleStatus = selectedIdleStatus ?? idleStatus;

  useEffect(() => {
    if (previewStock) return;
    let active = true;
    void Promise.resolve(createClient().rpc("admin_get_black_market_stock"))
      .then(({ data, error }) => {
        if (!active) return;
        if (error) throw error;
        const next = data as Stock;
        setStock(next);
        setDay(next.scheduledDay ?? next.minDay);
        setPrices(savedPrices(next));
      })
      .catch(() => {
        if (active) {
          setFailed(true);
          setMessage(t("unavailable"));
        }
      });
    return () => {
      active = false;
    };
  }, [t, previewStock]);

  function replaceLot(card: StockItem) {
    if (!replacing) return;
    const next = { ...prices, [card.instanceId]: prices[replacing.instanceId] };
    delete next[replacing.instanceId];
    setPrices(next);
    setReplacing(undefined);
    setQuery("");
    setCategory("");
    setFailed(false);
    setMessage("");
  }

  async function saveIdleStatus(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (previewStock || busy || editedIdleStatus === idleStatus) return;
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const { error } = await createClient().rpc(
        "admin_set_black_market_idle_status",
        { p_status: editedIdleStatus }
      );
      if (error) throw error;
      setStock(
        previous => previous && { ...previous, idleStatus: editedIdleStatus }
      );
      setSelectedIdleStatus(undefined);
      setMessage(t("idleStatusSaved"));
    } catch {
      setFailed(true);
      setMessage(t("unavailable"));
    } finally {
      setBusy(false);
    }
  }

  async function scheduleEdition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (previewStock || busy || invalidPrice) return;
    setBusy(true);
    setMessage("");
    setFailed(false);
    try {
      const db = createClient();
      const { error } = await db.rpc("admin_schedule_black_market_edition", {
        p_day: day,
        p_card_ids: selected,
        p_starting_prices: selected.map(id => Number(prices[id]))
      });
      if (error) throw error;
      const { data, error: refreshError } = await db.rpc(
        "admin_get_black_market_stock"
      );
      if (refreshError) throw refreshError;
      const next = data as Stock;
      setStock(next);
      setDay(next.scheduledDay ?? "");
      setPrices(savedPrices(next));
      setMessage(t("editionSaved"));
    } catch (error) {
      const code =
        typeof error === "object" && error && "message" in error
          ? String(error.message)
          : "";
      const keys: Record<string, string> = {
        BLACK_MARKET_DISABLED: "disabled",
        BLACK_MARKET_CARD_UNAVAILABLE: "cardUnavailable",
        BLACK_MARKET_INVALID_DAY: "invalidDay",
        BLACK_MARKET_INVALID_SELECTION: "invalidSelection",
        BLACK_MARKET_INVALID_STARTING_PRICE: "invalidStartingPrice",
        BLACK_MARKET_EDITION_STARTED: "editionStarted"
      };
      setFailed(true);
      setMessage(t(keys[code] ?? "unavailable"));
    } finally {
      setBusy(false);
    }
  }

  const categories = [
    ...new Set(stock?.items.map(item => item.category))
  ].sort();
  const categoryFilter = categories.includes(category) ? category : "";
  const matches = stock?.items.filter(
    item =>
      (!rarity || item.rarity === rarity) &&
      (!categoryFilter || item.category === categoryFilter) &&
      matchesCardSearch(query, [item.name, item.rarity])
  );
  const copiesByName = new Map<string, number>();
  for (const item of stock?.items ?? []) {
    copiesByName.set(item.name, (copiesByName.get(item.name) ?? 0) + 1);
  }
  const recoveryRuns = stock?.recoveryRuns ?? [];
  return (
    <div className="yk-black-market-admin">
      {message && <p role={failed ? "alert" : "status"}>{message}</p>}
      {!stock && !failed && <p role="status">{t("loading")}</p>}
      {stock && (
        <>
          <form
            className="yk-black-market-idle-settings"
            onSubmit={event => void saveIdleStatus(event)}
          >
            <p id="black-market-idle-status-hint">{t("idleStatusHint")}</p>
            <label>
              {t("idleStatus")}
              <select
                aria-describedby="black-market-idle-status-hint"
                value={editedIdleStatus}
                onChange={event =>
                  setSelectedIdleStatus(
                    event.target.value === "closed" ? "closed" : "upcoming"
                  )
                }
                disabled={busy}
              >
                <option value="closed">{t("closed")}</option>
                <option value="upcoming">{t("comingSoon")}</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={
                busy || !!previewStock || editedIdleStatus === idleStatus
              }
            >
              {t("saveIdleStatus")}
            </button>
          </form>
          <form
            className="yk-black-market-edition"
            onSubmit={event => void scheduleEdition(event)}
          >
            <header>
              <h2>{t("nextEdition")}</h2>
              <p>{t("editionHours")}</p>
              {stock.automaticSelection && (
                <p className="yk-black-market-auto-note">
                  {t("automaticSelection")}
                </p>
              )}
            </header>
            <div className="yk-black-market-edition-rules">
              <p>{t("rarityBidRule", { rarity: "LR", amount: 1000 })}</p>
              <p>{t("rarityBidRule", { rarity: "SSR", amount: 500 })}</p>
            </div>
            <label className="yk-black-market-edition-day">
              {t("openingDay")}
              <input
                name="opening-day"
                type="date"
                required
                min={stock.minDay}
                step={7}
                value={day}
                onChange={event => setDay(event.target.value)}
                disabled={busy}
              />
            </label>
            {!stock.enabled && <p role="status">{t("scheduleDisabled")}</p>}
            <fieldset disabled={busy}>
              <legend>{t("stock")}</legend>
              <span id="black-market-first-copy-label" hidden>
                {collection("firstLrBadge")}
              </span>
              {stock.items.length ? (
                <>
                  <div className="yk-black-market-stock-filters">
                    <label>
                      {t("searchStock")}
                      <input
                        type="search"
                        value={query}
                        onChange={event => setQuery(event.target.value)}
                      />
                    </label>
                    <label>
                      {tm("rarity")}
                      <select
                        value={rarity}
                        onChange={event => setRarity(event.target.value)}
                      >
                        <option value="">{t("allStockOptions")}</option>
                        <option value="LR">LR</option>
                        <option value="SSR">SSR</option>
                      </select>
                    </label>
                    <label>
                      {tm("category")}
                      <select
                        value={categoryFilter}
                        onChange={event => setCategory(event.target.value)}
                      >
                        <option value="">{t("allStockOptions")}</option>
                        {categories.map(option => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  {matches?.length ? (
                    <ul className="yk-black-market-edition-stock">
                      {matches.map(item => {
                        const { instanceId, startingPrice, ...card } = item;
                        const checked = Object.hasOwn(prices, instanceId);
                        const shortId = instanceId.slice(-6);
                        return (
                          <li
                            key={instanceId}
                            className="yk-black-market-edition-lot"
                          >
                            <label className="yk-black-market-lot-target">
                              <input
                                className="sr-only"
                                type="checkbox"
                                aria-label={t("stockOption", {
                                  name: card.name,
                                  rarity: card.rarity,
                                  id: shortId
                                })}
                                aria-describedby={
                                  card.firstLrCopy
                                    ? "black-market-first-copy-label"
                                    : undefined
                                }
                                checked={checked}
                                disabled={
                                  !checked && selected.length >= maxLots
                                }
                                onChange={() => {
                                  setPrices(previous => {
                                    if (Object.hasOwn(previous, instanceId)) {
                                      const next = { ...previous };
                                      delete next[instanceId];
                                      return next;
                                    }
                                    return Object.keys(previous).length <
                                      maxLots
                                      ? {
                                          ...previous,
                                          [instanceId]: defaultPrice({
                                            startingPrice,
                                            rarity: card.rarity
                                          })
                                        }
                                      : previous;
                                  });
                                }}
                              />
                            </label>
                            <div aria-hidden="true">
                              <YokaiCard
                                {...card}
                                instanceId={instanceId}
                                animated={false}
                                imageSizes={GRID_CARD_IMAGE_SIZES}
                              />
                              <div className="yk-black-market-lot-state">
                                <span className="yk-black-market-lot-mark">
                                  ✓
                                </span>
                                {t(checked ? "stockSelected" : "stockAdd")}
                              </div>
                              {(copiesByName.get(card.name) ?? 0) > 1 && (
                                <span className="yk-black-market-lot-copy">
                                  #{shortId}
                                </span>
                              )}
                            </div>
                            {checked && (
                              <label className="yk-black-market-lot-price">
                                {t("startingPrice")}
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={minPrice}
                                  max={maxPrice}
                                  step={1}
                                  required
                                  value={prices[instanceId]}
                                  aria-label={t("startingPriceFor", {
                                    name: card.name,
                                    id: shortId
                                  })}
                                  aria-invalid={
                                    !validPrice(prices[instanceId]) || undefined
                                  }
                                  onChange={event => {
                                    const value = event.target.value;
                                    setPrices(previous => ({
                                      ...previous,
                                      [instanceId]: value
                                    }));
                                  }}
                                />
                              </label>
                            )}
                            {checked && (
                              <button
                                type="button"
                                className="yk-black-market-replace"
                                aria-haspopup="dialog"
                                aria-label={t("replaceLotFor", {
                                  name: card.name
                                })}
                                onClick={() => setReplacing(item)}
                              >
                                {t("replaceLot")}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="mt-3">{t("noStockMatch")}</p>
                  )}
                </>
              ) : (
                <p>{t("emptyStock")}</p>
              )}
            </fieldset>
            {invalidPrice && <p role="status">{t("invalidStartingPrice")}</p>}
            <div className="yk-black-market-edition-actions">
              <p role="status">
                {t("selectedLots", { count: selected.length })}
                <span className="block font-bold">
                  {lrCount} LR · {selected.length - lrCount} SSR
                </span>
                {stock.scheduledDay &&
                  (selected.length !== stock.selectedIds.length ||
                    stock.items.some(
                      item =>
                        stock.selectedIds.includes(item.instanceId) &&
                        prices[item.instanceId] !== defaultPrice(item)
                    )) && (
                    <span className="block text-sm">
                      {t("unsavedSelection")}
                    </span>
                  )}
              </p>
              <button
                disabled={
                  busy ||
                  !stock.enabled ||
                  !day ||
                  !selected.length ||
                  invalidPrice
                }
                type="submit"
              >
                {t(stock.scheduledDay ? "updateEdition" : "scheduleEdition")}
              </button>
            </div>
          </form>
          {replacing && (
            <ReplaceLot
              current={replacing}
              options={stock.items.filter(
                item =>
                  item.rarity === replacing.rarity &&
                  !Object.hasOwn(prices, item.instanceId)
              )}
              onChoose={replaceLot}
              onClose={() => setReplacing(undefined)}
            />
          )}
          {!previewStock && <RecoveryQueue enabled={stock.enabled} />}
          <section
            className="yk-black-market-recovery-log"
            aria-labelledby="black-market-recovery-log-heading"
          >
            <h2 id="black-market-recovery-log-heading">{t("recoveryLog")}</h2>
            {recoveryRuns.length ? (
              <ul>
                {recoveryRuns.map(run => (
                  <li key={run.id}>
                    <time dateTime={run.checkedAt}>
                      {format.dateTime(new Date(run.checkedAt), {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "Europe/Paris"
                      })}
                    </time>
                    <span>
                      {t("recoveryCounts", {
                        lr: run.recoveredLR,
                        ssr: run.recoveredSSR
                      })}
                    </span>
                    <span>
                      {t("recoveryAccounts", {
                        checked: run.checkedAccounts,
                        deferred: run.deferredAccounts
                      })}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t("noRecoveryRuns")}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}

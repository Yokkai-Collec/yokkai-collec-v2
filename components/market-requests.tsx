"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Field, Modal, Karas } from "@/components/ui";
import {
  invalidatePlayerSnapshots,
  searchCards,
  type Card
} from "@/lib/data/cards";
import {
  browseRequests,
  cancelRequest,
  createRequest,
  fillRequest,
  setRequestNotifications,
  type MarketRequest,
  type RequestPage
} from "@/lib/data/market-requests";
import { startVisiblePolling } from "@/lib/ui/visible-polling";

function useRequestError() {
  const t = useTranslations("marketRequests");
  return useCallback(
    (error: unknown) => {
      const key = error instanceof Error ? error.message : "";
      return t.has(`errors.${key}`) ? t(`errors.${key}`) : t("errors.generic");
    },
    [t]
  );
}

export function RequestSale({
  request,
  onChange
}: {
  request: MarketRequest;
  onChange: () => void;
}) {
  const t = useTranslations("marketRequests"),
    format = useFormatter(),
    message = useRequestError();
  const [open, setOpen] = useState(false),
    [copy, setCopy] = useState(request.copies[0]?.id ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selling = useRef(false);
  const selectedCopy =
    request.copies.find(item => item.id === copy) ?? request.copies[0];
  async function sell() {
    if (selling.current || !selectedCopy) return;
    selling.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await fillRequest(request.id, selectedCopy.id);
      onChange();
      if (result.status === "expired") setError(t("errors.REQUEST_CLOSED"));
      else setOpen(false);
    } catch (e) {
      setError(message(e));
      onChange();
    } finally {
      selling.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={!request.copies.length}>
        {t("sell", { amount: request.price })}
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={t("confirmSale")}
      >
        <div className="space-y-4">
          <p>
            {request.card.name} · {request.card.rarity}
            {request.card.shiny ? " ✧" : ""}
            {request.card.isEvolved ? " Evolved" : ""}
          </p>
          <label className="block">
            {t("chooseCopy")}
            <select
              className="yk-field-control mt-2 w-full"
              value={selectedCopy?.id ?? ""}
              disabled={busy}
              onChange={e => setCopy(e.target.value)}
            >
              {request.copies.map((item, index) => (
                <option key={item.id} value={item.id}>
                  {t("copyNumber", { index: index + 1 })}
                </option>
              ))}
            </select>
          </label>
          {selectedCopy && (
            <p className="text-sm">
              {t("copy", {
                index: request.copies.indexOf(selectedCopy) + 1,
                date: format.dateTime(new Date(selectedCopy.obtainedAt))
              })}
            </p>
          )}
          <p>{t("net", { amount: request.net })}</p>
          <p className="text-sm text-ink-3">{t("immediate")}</p>
          {error && <p role="alert">{error}</p>}
          <Button disabled={busy || !selectedCopy} onClick={() => void sell()}>
            {busy ? t("working") : t("sell", { amount: request.price })}
          </Button>
        </div>
      </Modal>
    </>
  );
}

export function CreateRequest({
  card,
  onChange
}: {
  card: Card & { isEvolved?: boolean };
  onChange?: () => void;
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [open, setOpen] = useState(false),
    [price, setPrice] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const key = useRef<string>(""),
    submitting = useRef(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError("");
    key.current ||= crypto.randomUUID();
    try {
      await createRequest(card, Number(price), key.current);
      key.current = "";
      setOpen(false);
      setPrice("");
      onChange?.();
    } catch (e) {
      setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          key.current = "";
          setError("");
          setOpen(true);
        }}
      >
        {t("create")}
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={t("create")}
      >
        <form onSubmit={e => void submit(e)} className="space-y-4">
          <p>
            {card.name} · {card.rarity}
            {card.shiny ? " ✧" : ""}
            {card.isEvolved ? " Evolved" : ""}
          </p>
          <Field
            label={t("price")}
            type="number"
            inputMode="numeric"
            min={10}
            max={2147483647}
            step={1}
            required
            value={price}
            disabled={busy}
            onChange={e => {
              setPrice(e.target.value);
              key.current = "";
            }}
          />
          <p className="text-sm text-ink-3">{t("reservation")}</p>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? t("working") : t("publish")}
          </Button>
        </form>
      </Modal>
    </>
  );
}

export function CardRequests({
  card
}: {
  card: Card & { isEvolved?: boolean };
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [best, setBest] = useState<MarketRequest>(),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const page = await browseRequests({
        p_card_id: card.id,
        p_owned: true,
        p_shiny: !!card.shiny,
        p_evolved: !!card.isEvolved,
        p_rarity: card.rarity,
        p_limit: 2
      });
      setBest(page.items.find(r => !r.mine));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }, [card.id, card.rarity, card.shiny, card.isEvolved, message]);
  useEffect(() => startVisiblePolling(refresh, 15000), [refresh]);
  return (
    <section className="mt-4 flex flex-wrap gap-3" aria-label={t("title")}>
      <CreateRequest card={card} onChange={() => void refresh()} />
      {best && (
        <div className="w-full space-y-2">
          <p>{t("best", { amount: best.price })}</p>
          <RequestSale request={best} onChange={() => void refresh()} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </section>
  );
}

export default function MarketRequests() {
  const t = useTranslations("marketRequests"),
    format = useFormatter(),
    message = useRequestError();
  const [page, setPage] = useState<RequestPage>(),
    [query, setQuery] = useState(""),
    [owned, setOwned] = useState(false),
    [mine, setMine] = useState(false),
    [pageNumber, setPageNumber] = useState(0),
    [error, setError] = useState("");
  const [cards, setCards] = useState<Card[]>([]),
    [cardQuery, setCardQuery] = useState(""),
    [busy, setBusy] = useState(false),
    [now, setNow] = useState(0);
  const [notificationPending, setNotificationPending] = useState<boolean>();
  const sequence = useRef(0);
  const observed = useRef(new Map<string, string>());
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await browseRequests({
        p_query: query,
        p_owned: owned,
        p_mine: mine,
        p_limit: 51,
        p_offset: pageNumber * 50
      });
      if (sequence.current === id) {
        for (const r of next.items) {
          if (
            r.mine &&
            observed.current.get(r.id) === "open" &&
            r.status !== "open"
          )
            invalidatePlayerSnapshots(
              r.status === "filled" ? ["balance", "collection"] : ["balance"]
            );
          observed.current.set(r.id, r.status);
        }
        setPage(next);
        setError("");
      }
    } catch (e) {
      if (sequence.current === id) setError(message(e));
    }
  }, [query, owned, mine, pageNumber, message]);
  useEffect(() => startVisiblePolling(refresh, 15000), [refresh]);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      if (!cardQuery.trim()) {
        setCards([]);
        return;
      }
      void searchCards(cardQuery, 12).then(
        value => {
          if (active) setCards(value);
        },
        e => {
          if (active) setError(message(e));
        }
      );
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [cardQuery, message]);
  async function cancel(id: string) {
    setBusy(true);
    try {
      const status = await cancelRequest(id);
      await refresh();
      if (status === "filled") setError(t("errors.REQUEST_CLOSED"));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function preference(enabled: boolean) {
    setNotificationPending(enabled);
    setBusy(true);
    try {
      await setRequestNotifications(enabled);
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setNotificationPending(undefined);
      setBusy(false);
    }
  }
  return (
    <section className="yk-market-requests space-y-6" aria-label={t("title")}>
      <header className="space-y-3">
        <h2 className="font-display text-2xl">{t("title")}</h2>
        <p>{t("description")}</p>
      </header>
      <div className="flex flex-wrap gap-3">
        <Button
          variant={!mine ? "primary" : "secondary"}
          onClick={() => {
            setMine(false);
            setPageNumber(0);
          }}
          aria-pressed={!mine}
        >
          {t("open")}
        </Button>
        <Button
          variant={mine ? "primary" : "secondary"}
          onClick={() => {
            setMine(true);
            setPageNumber(0);
          }}
          aria-pressed={mine}
        >
          {t("mine")}
        </Button>
      </div>
      <Field
        label={t("search")}
        type="search"
        value={query}
        onChange={e => {
          setQuery(e.target.value);
          setPageNumber(0);
        }}
      />
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={owned}
          onChange={e => {
            setOwned(e.target.checked);
            setPageNumber(0);
          }}
        />
        {t("owned")}
      </label>
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={notificationPending ?? page?.notificationsEnabled ?? false}
          disabled={!page || busy}
          onChange={e => void preference(e.target.checked)}
        />
        {t("notifications")}
      </label>
      <details className="rounded-panel border border-white/10 p-4">
        <summary className="cursor-pointer font-bold">{t("create")}</summary>
        <Field
          label={t("catalogueSearch")}
          className="mt-4"
          type="search"
          value={cardQuery}
          onChange={e => setCardQuery(e.target.value)}
        />
        <ul className="mt-3 space-y-3">
          {cards.map(card => (
            <li
              key={card.id}
              className="flex flex-wrap items-center justify-between gap-3"
            >
              <span>
                {card.name} · {card.rarity}
              </span>
              <CreateRequest card={card} onChange={() => void refresh()} />
            </li>
          ))}
        </ul>
      </details>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      {!page && !error && <p role="status">{t("loading")}</p>}
      {page?.items.length === 0 && <p>{t("empty")}</p>}
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {page?.items.slice(0, 50).map(r => {
          const active =
            r.status === "open" && (!now || Date.parse(r.expiresAt) > now);
          const seconds = Math.max(
            0,
            Math.floor((Date.parse(r.expiresAt) - now) / 1000)
          );
          return (
            <li
              key={r.id}
              className="min-w-0 space-y-3 rounded-panel border border-white/10 p-4"
            >
              <h3 className="break-words font-display">{r.card.name}</h3>
              <p className="text-sm text-ink-3">
                {r.card.rarity}
                {r.card.shiny ? " ✧" : ""}
                {r.card.isEvolved ? " Evolved" : ""}
              </p>
              <Karas amount={r.price} />
              <p className="text-sm">
                {active
                  ? now
                    ? t("remaining", {
                        days: Math.floor(seconds / 86400),
                        hours: Math.floor(seconds / 3600) % 24,
                        minutes: Math.floor(seconds / 60) % 60
                      })
                    : t("loading")
                  : t(
                      `status.${r.refundPending ? "expiredPending" : r.status === "open" ? "expired" : r.status}`
                    )}
              </p>
              {active &&
                (r.mine ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void cancel(r.id)}
                  >
                    {t("cancel")}
                  </Button>
                ) : r.copies.length > 0 ? (
                  <RequestSale request={r} onChange={() => void refresh()} />
                ) : (
                  <p className="text-sm">{t("noCopy")}</p>
                ))}
              {r.mine &&
                (r.refundPending || (r.status === "open" && !active)) && (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void cancel(r.id)}
                  >
                    {t("refund")}
                  </Button>
                )}
              {r.saleId && (
                <Link
                  className="yk-button-secondary"
                  href={`/market/${r.saleId}`}
                >
                  {t("receipt")}
                </Link>
              )}
              <p className="text-xs text-ink-3">
                {format.dateTime(new Date(r.createdAt))}
              </p>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap gap-3">
        {pageNumber > 0 && (
          <Button variant="secondary" onClick={() => setPageNumber(n => n - 1)}>
            {t("previous")}
          </Button>
        )}
        {page && page.items.length > 50 && (
          <Button variant="secondary" onClick={() => setPageNumber(n => n + 1)}>
            {t("more")}
          </Button>
        )}
      </div>
    </section>
  );
}

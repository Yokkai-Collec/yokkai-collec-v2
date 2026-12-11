"use client";

import { useId, useRef, useState } from "react";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { Button, Field, Pagination } from "@/components/ui";
import { CardShell } from "@/components/card-shell";
import { YokaiCard } from "@/components/yokai-card";
import type { RequestDraft } from "@/lib/data/market-requests";
import {
  isRequestPrice,
  isRequestPriceInput
} from "@/lib/ui/market-request-drafts";
import { matchesCardSearch } from "@/lib/ui/card-search";

function PriceField({
  label,
  value,
  onChange,
  disabled,
  className,
  onFocus,
  onBlur,
  onKeyDown
}: {
  label: string;
  value: string;
  onChange: (price: string) => void;
  disabled: boolean;
  className?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}) {
  const t = useTranslations("marketRequests");
  return (
    <Field
      label={label}
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={10}
      autoComplete="off"
      value={value}
      disabled={disabled}
      className={className}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      error={
        value && !isRequestPrice(value)
          ? t("errors.INVALID_REQUEST")
          : undefined
      }
      onChange={event => {
        if (isRequestPriceInput(event.target.value))
          onChange(event.target.value);
      }}
    />
  );
}

export function RequestPricing({
  drafts,
  onChange,
  busy,
  error,
  onSubmit,
  onBack
}: {
  drafts: RequestDraft[];
  onChange: (drafts: RequestDraft[]) => void;
  busy: boolean;
  error: string;
  onSubmit: (event: React.FormEvent) => void;
  onBack?: () => void;
}) {
  const t = useTranslations("marketRequests");
  const [common, setCommon] = useState("");
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<string>();
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  const ready = drafts.filter(item => isRequestPrice(item.price));
  const total = ready.reduce((sum, item) => sum + Number(item.price), 0);
  const filtered = drafts.filter(
    item =>
      (!missingOnly ||
        !isRequestPrice(item.price) ||
        editing === item.card.id) &&
      matchesCardSearch(query, [item.card.name, item.card.anime])
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / 20));
  const activePage = Math.min(page, pageCount);
  function apply(emptyOnly: boolean) {
    if (!isRequestPrice(common)) return;
    onChange(
      drafts.map(item =>
        (!emptyOnly || !item.price) && item.price !== common
          ? { ...item, price: common, key: crypto.randomUUID() }
          : item
      )
    );
    setPage(1);
  }
  return (
    <form className="yk-request-pricing-form" onSubmit={onSubmit}>
      {drafts.length > 1 && (
        <>
          <div className="yk-request-price-tools">
            <PriceField
              label={t("commonPrice")}
              value={common}
              onKeyDown={event => {
                if (event.key === "Enter") event.preventDefault();
              }}
              onChange={setCommon}
              disabled={busy}
            />
            <Button
              variant="secondary"
              disabled={busy || !isRequestPrice(common)}
              onClick={() => apply(true)}
            >
              {t("applyEmptyPrices")}
            </Button>
            <Button
              variant="secondary"
              disabled={busy || !isRequestPrice(common)}
              onClick={() => apply(false)}
            >
              {t("applyAllPrices")}
            </Button>
          </div>
          <div className="yk-request-price-search">
            <Field
              label={t("searchSelection")}
              type="search"
              value={query}
              disabled={busy}
              onChange={event => {
                setQuery(event.target.value);
                setPage(1);
              }}
            />
            <label>
              <input
                type="checkbox"
                checked={missingOnly}
                disabled={busy}
                onChange={event => {
                  setMissingOnly(event.target.checked);
                  setPage(1);
                }}
              />
              {t("missingPricesOnly")}
            </label>
          </div>
        </>
      )}
      <div
        id={listId}
        ref={list}
        className="yk-request-price-list"
        aria-label={t("selectedCards")}
      >
        {filtered.slice((activePage - 1) * 20, activePage * 20).map(item => (
          <div
            key={item.card.id}
            className={
              drafts.length === 1
                ? "yk-request-sale-layout"
                : "yk-request-price-row"
            }
          >
            <div className="yk-request-sale-art">
              {drafts.length === 1 ? (
                <CardShell>
                  <YokaiCard {...item.card} imageSizes="280px" />
                </CardShell>
              ) : (
                <Image
                  src={item.card.image || "/images/card-placeholder.svg"}
                  alt={item.card.name}
                  width={48}
                  height={64}
                  unoptimized
                  loading="lazy"
                />
              )}
            </div>
            <div className="yk-request-price-fields">
              <p>
                {item.card.name} · {item.card.rarity}
                {item.card.shiny ? " ✧" : ""}
                {item.card.isEvolved ? " Evolved" : ""}
              </p>
              <PriceField
                className="yk-request-individual-price"
                label={t("priceFor", { name: item.card.name })}
                value={item.price}
                disabled={busy}
                onFocus={() => setEditing(item.card.id)}
                onBlur={() => setEditing(undefined)}
                onChange={price =>
                  onChange(
                    drafts.map(draft =>
                      draft.card.id === item.card.id
                        ? { ...draft, price, key: crypto.randomUUID() }
                        : draft
                    )
                  )
                }
              />
            </div>
          </div>
        ))}
        {!filtered.length && <p role="status">{t("noSelectedMatch")}</p>}
      </div>
      <Pagination
        page={activePage}
        pageCount={pageCount}
        scrollTargetId={listId}
        onPageChange={number => {
          setPage(number);
          list.current?.scrollTo({ top: 0 });
        }}
      />
      <footer className="yk-request-pricing-footer">
        <div className="yk-request-price-summary">
          <strong className="yk-request-total">
            {t("total", { amount: total })}
          </strong>
          <span role="status">
            {t("pricesReady", { ready: ready.length, count: drafts.length })}
          </span>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="yk-request-price-actions">
          {onBack && (
            <Button variant="secondary" disabled={busy} onClick={onBack}>
              {t("editSelection")}
            </Button>
          )}
          <Button
            type="submit"
            disabled={busy || !drafts.length || ready.length !== drafts.length}
          >
            {busy ? t("working") : t("publishMany", { count: drafts.length })}
          </Button>
        </div>
        <details className="yk-request-reservation-details">
          <summary>{t("reservationDetails")}</summary>
          <p>{t("reservation")}</p>
        </details>
      </footer>
    </form>
  );
}

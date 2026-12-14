"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Pagination } from "@/components/ui";
import { YokaiCard } from "@/components/yokai-card";
import type { PaniniAlbumCard, PaniniAlbumCardPage } from "@/lib/data/cards";
import type { AdvancePrestige, BinderPrestige } from "@/lib/ui/binder-prestige";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";

const advance: AdvancePrestige = async (key, stage, id) => {
  const { data, error } = await createClient().rpc("advance_binder_prestige", {
    p_binder_key: key,
    p_stage: stage,
    p_card_id: id
  });
  if (error || !data) throw new Error("PRESTIGE_UNAVAILABLE");
  publishPlayerSnapshotInvalidation(["collection", "profile"]);
  return data;
};

type Props = {
  state: BinderPrestige;
  loadCards: (options: {
    license: string;
    query: string;
    page: number;
    pageSize: number;
    ownedOnly: boolean;
  }) => Promise<PaniniAlbumCardPage>;
  onUpdate: (next: BinderPrestige) => void;
  onAdvance?: AdvancePrestige;
  refresh: () => void;
};

function Choices({
  state,
  loadCards,
  choose
}: Pick<Props, "state" | "loadCards"> & {
  choose: (card: PaniniAlbumCard) => void;
}) {
  const t = useTranslations("collectionUi.prestige");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<PaniniAlbumCardPage | null>();
  const pageSize = 12;
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        void loadCards({
          license: state.key,
          query,
          page,
          pageSize,
          ownedOnly: true
        }).then(
          data => {
            if (active) setResult(data);
          },
          () => {
            if (active) setResult(null);
          }
        );
      },
      query ? 200 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [state.key, loadCards, query, page, retry]);
  const cards = result?.items.filter(
    card =>
      card.owned &&
      card.countsForCompletion !== false &&
      card.id !== state.first
  );
  return (
    <>
      <input
        type="search"
        className="yk-input w-full"
        aria-label={t("search")}
        placeholder={t("search")}
        value={query}
        onChange={event => {
          setQuery(event.target.value);
          setResult(undefined);
          setPage(1);
        }}
      />
      {result === null ? (
        <Button
          variant="secondary"
          onClick={() => {
            setResult(undefined);
            setRetry(n => n + 1);
          }}
        >
          {t("retry")}
        </Button>
      ) : !result ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          {cards?.length ? (
            <div className="yk-prestige-options">
              {cards.map(card => (
                <button
                  type="button"
                  key={card.id}
                  aria-label={t("preview", { name: card.name })}
                  onClick={() => choose(card)}
                >
                  <YokaiCard {...card} animated={false} />
                </button>
              ))}
            </div>
          ) : (
            <p>{t("empty")}</p>
          )}
          {result.total > pageSize && (
            <Pagination
              page={page}
              pageCount={Math.ceil(result.total / pageSize)}
              onPageChange={n => {
                setResult(undefined);
                setPage(n);
              }}
            />
          )}
        </>
      )}
    </>
  );
}

export function BinderPrestigePanel({
  state,
  loadCards,
  onAdvance = advance,
  onUpdate,
  refresh
}: Props) {
  const t = useTranslations("collectionUi.prestige");
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<PaniniAlbumCard>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const { stage, ready } = state;
  const needsCard = stage === 0 || (stage === 1 && state.total > 1);
  const steps = [
    [state.owned, state.total],
    [state.ssrInfinity, state.ssr],
    [state.ssrInfinity + state.lrInfinity, state.ssr + state.lr]
  ];
  const labels = [t("classic"), t("ssr"), state.lr ? t("both") : t("ssr")];
  const rewards = [
    t("first"),
    state.total === 1 ? t("single") : t("second"),
    t("all")
  ];
  async function confirm() {
    if (lock.current || !ready || (needsCard && !chosen)) return;
    lock.current = true;
    setBusy(true);
    try {
      const updated = await onAdvance(state.key, stage + 1, chosen?.id ?? null);
      setOpen(false);
      onUpdate(updated);
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="yk-prestige" aria-label={t("title")}>
      <div className="yk-prestige-head">
        <strong aria-live="polite">
          <span aria-hidden="true">✦</span>{" "}
          {stage ? t("rank" + stage) : t("title")}
        </strong>
        {stage === 3 ? (
          <span>{t("master")}</span>
        ) : (
          <Button
            className="yk-prestige-action"
            variant={ready ? "primary" : "secondary"}
            onClick={() => {
              setChosen(undefined);
              setFailed(false);
              setOpen(true);
            }}
          >
            {ready
              ? needsCard
                ? t("choose")
                : t("activate", { rank: t("rank" + (stage + 1)) })
              : t("details")}
          </Button>
        )}
      </div>
      <ol>
        {steps.map(([current, total], i) => (
          <li
            key={i}
            data-step={stage > i ? "done" : stage === i ? "next" : "locked"}
          >
            <div>
              <strong>{t("rank" + (i + 1))}</strong>
              <b>{stage > i ? "✓" : current + " / " + total}</b>
            </div>
            <span>{labels[i]}</span>
            <progress
              max={total}
              value={stage > i ? total : current}
              aria-label={t("rank" + (i + 1))}
            />
            {stage <= i && <small>{rewards[i]}</small>}
          </li>
        ))}
      </ol>
      {stage < 3 && (
        <Modal
          open={open}
          title={t("rank" + (stage + 1))}
          className="yk-prestige-modal"
          onClose={() => {
            if (!busy) setOpen(false);
          }}
        >
          <div className="yk-prestige-body">
            {failed ? (
              <>
                <p role="alert">{t("error")}</p>
                <Button
                  onClick={() => {
                    setOpen(false);
                    refresh();
                  }}
                >
                  {t("retry")}
                </Button>
              </>
            ) : !ready ? (
              <>
                <p>{t("requirements")}</p>
                <p>{t("trade")}</p>
              </>
            ) : needsCard && !chosen ? (
              <>
                <p>{rewards[stage]}</p>
                <Choices
                  state={state}
                  loadCards={loadCards}
                  choose={setChosen}
                />
              </>
            ) : (
              <>
                {chosen && (
                  <div className="yk-prestige-preview">
                    <YokaiCard {...chosen} prestige animated={false} />
                  </div>
                )}
                <strong>
                  {chosen
                    ? t("confirmChoice", {
                        name: chosen.name,
                        rarity: chosen.rarity
                      })
                    : rewards[stage]}
                </strong>
                <p>{t("trade")}</p>
                <div className="flex flex-wrap gap-3 justify-end">
                  {chosen && (
                    <Button
                      variant="secondary"
                      disabled={busy}
                      onClick={() => setChosen(undefined)}
                    >
                      {t("back")}
                    </Button>
                  )}
                  <Button
                    className="yk-prestige-action"
                    disabled={busy}
                    onClick={() => void confirm()}
                  >
                    {busy
                      ? t("saving")
                      : t("activate", { rank: t("rank" + (stage + 1)) })}
                  </Button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}

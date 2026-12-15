"use client";

import { useId, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Pagination } from "@/components/ui";
import { YokaiCard } from "@/components/yokai-card";
import type { PaniniAlbumCard, PaniniAlbumCardPage } from "@/lib/data/cards";
import { MasterRecord } from "@/components/master-record";
import type {
  AdvancePrestige,
  BinderPrestige,
  SetMasterCard
} from "@/lib/ui/binder-prestige";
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

const setMaster: SetMasterCard = async (key, cardId) => {
  const { data, error } = await createClient().rpc("set_master_card", {
    p_binder_key: key,
    p_card_id: cardId
  });
  if (error || !data?.masterCard) throw new Error("MASTER_CARD_UNAVAILABLE");
  publishPlayerSnapshotInvalidation(["collection", "profile"]);
  return data;
};

type Props = {
  onSetMasterCard?: SetMasterCard;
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
      (state.stage === 3 ||
        (card.countsForCompletion !== false && card.id !== state.first))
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
                  <YokaiCard
                    {...card}
                    {...(state.stage === 3
                      ? { prestige: true, masterBadgeLabel: t("rank3") }
                      : {})}
                    animated={false}
                  />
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
  onSetMasterCard = setMaster,
  onUpdate,
  refresh
}: Props) {
  const t = useTranslations("collectionUi.prestige");
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<PaniniAlbumCard>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const { stage, ready } = state;
  const choosingMaster = stage === 3 && !!state.worldRank && !state.masterCard;
  const needsCard = stage === 0 || choosingMaster;
  const skipLR = state.lr === 0;
  const nextRank = stage === 1 && skipLR ? 3 : stage + 1;
  const steps = [
    [state.owned, state.total],
    [state.lrInfinity, state.lr],
    [state.ssrInfinity, state.ssr]
  ];
  const labels = [t("classic"), t("lr"), t("ssr")];
  const rewards = [t("first"), t("lrReward"), t("all")];
  async function confirm() {
    if (lock.current || (!ready && !choosingMaster) || (needsCard && !chosen))
      return;
    lock.current = true;
    setBusy(true);
    try {
      const updated =
        choosingMaster && chosen
          ? await onSetMasterCard(state.key, chosen.id)
          : await onAdvance(
              state.key,
              nextRank,
              needsCard ? (chosen?.id ?? null) : null
            );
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
      <div className="yk-prestige-summary">
        <button
          type="button"
          className="yk-prestige-toggle"
          aria-expanded={expanded}
          aria-controls={detailsId}
          onClick={() => setExpanded(value => !value)}
        >
          <strong aria-live="polite">
            <span aria-hidden="true">✦</span>{" "}
            {stage ? t("rank" + stage) : t("title")}
          </strong>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path d="m3 6 5 5 5-5" />
          </svg>
        </button>
        {stage === 3 && state.worldRank && (
          <MasterRecord compact state={state} />
        )}
        {choosingMaster && (
          <Button
            className="yk-master-open"
            onClick={() => {
              setChosen(undefined);
              setFailed(false);
              setOpen(true);
            }}
          >
            {t("chooseMaster")}
          </Button>
        )}
        <div className="yk-prestige-head">
          {stage === 3 ? (
            state.worldRank ? null : (
              <span>✓ {skipLR ? "2/2" : "3/3"}</span>
            )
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
                  : t("activate", { rank: t("rank" + nextRank) })
                : t("details")}
            </Button>
          )}
        </div>
      </div>
      <div id={detailsId} hidden={!expanded}>
        {stage === 3 && (
          <>
            <MasterRecord state={state} />
            <p>{t("master")}</p>
            {state.masterCard && (
              <p>
                {t("selectedMaster", {
                  name: state.masterCard.name
                })}{" "}
                {t(state.masterCard.owned ? "feature" : "recover")}
              </p>
            )}
          </>
        )}
        <ol>
          {steps.map(([current, total], i) =>
            i === 1 && skipLR ? null : (
              <li
                key={i}
                data-step={
                  stage > i ? "done" : nextRank === i + 1 ? "next" : "locked"
                }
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
            )
          )}
        </ol>
      </div>
      {(stage < 3 || choosingMaster) && (
        <Modal
          open={open}
          title={choosingMaster ? t("chooseMaster") : t("rank" + nextRank)}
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
            ) : !ready && !choosingMaster ? (
              <>
                <p>{t(skipLR ? "requirementsNoLR" : "requirements")}</p>
                <p>{t("trade")}</p>
              </>
            ) : needsCard && !chosen ? (
              <>
                <p>
                  {choosingMaster ? t("masterIntro") : rewards[nextRank - 1]}
                </p>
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
                    <YokaiCard
                      {...chosen}
                      prestige
                      animated={choosingMaster}
                      masterBadgeLabel={choosingMaster ? t("rank3") : undefined}
                      masterCard={
                        choosingMaster
                          ? {
                              cardId: chosen.id,
                              frame: "solstice"
                            }
                          : undefined
                      }
                    />
                  </div>
                )}
                <strong>
                  {choosingMaster && chosen
                    ? t("confirmMaster", {
                        name: chosen.name
                      })
                    : chosen
                      ? t("confirmChoice", {
                          name: chosen.name,
                          rarity: chosen.rarity
                        })
                      : rewards[nextRank - 1]}
                </strong>
                <p>{t(choosingMaster ? "masterTrade" : "trade")}</p>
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
                      : choosingMaster
                        ? t("seal")
                        : t("activate", { rank: t("rank" + nextRank) })}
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

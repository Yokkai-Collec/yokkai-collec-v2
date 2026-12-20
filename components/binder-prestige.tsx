"use client";

import { type ReactNode, useId, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Pagination } from "@/components/ui";
import { CardShell } from "@/components/card-shell";
import { YokaiCard } from "@/components/yokai-card";
import type { PaniniAlbumCard, PaniniAlbumCardPage } from "@/lib/data/cards";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import { PrestigeLeaderboard } from "@/components/prestige-leaderboard";
import { MasterRecord } from "@/components/master-record";
import { prestigeActive, prestigeLimit } from "@/lib/ui/binder-prestige";
import type {
  AdvancePrestige,
  BoardPreview,
  PrestigeStage,
  BinderPrestige,
  SetMasterCard
} from "@/lib/ui/binder-prestige";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";

function rewardTerm(stage: PrestigeStage) {
  return function renderTerm(text: ReactNode) {
    return (
      <span className="yk-prestige-term" data-stage={stage}>
        {text}
      </span>
    );
  };
}

const rewardTerms = {
  prestige: rewardTerm(1),
  diamond: rewardTerm(3),
  infinity: rewardTerm(3)
};

const advance: AdvancePrestige = async (key, stage, id) => {
  const { data, error } = await createClient().rpc("advance_binder_prestige", {
    p_binder_key: key,
    p_stage: stage,
    p_card_id: id
  });
  if (error || !data) throw new Error("PRESTIGE_UNAVAILABLE");
  publishPlayerSnapshotInvalidation(["collection", "profile", "balance"]);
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
  binderName: string;
  previewBoard?: BoardPreview;
  firstCardName?: string;
  loadCards: (options: {
    license: string;
    query: string;
    rarity?: string;
    page: number;
    pageSize: number;
    ownedOnly: boolean;
  }) => Promise<PaniniAlbumCardPage>;
  onUpdate: (next: BinderPrestige) => void;
  onAdvance?: AdvancePrestige;
  refresh: () => void;
};

const initialSelection = { query: "", rarity: "", offset: 0 };

function pickerLayout() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  // Page size is capped by getPaniniAlbumCardsPage. On desktop keep
  // pagination independent of the number of rows visible in the picker.
  if (width >= 1024) {
    return {
      columns: Math.min(9, Math.floor((width - 72) / 145)),
      pageSize: 60
    };
  }
  const columns = Math.max(
    3,
    Math.floor(width < 600 ? (width - 34) / 86 : (width - 48) / 123)
  );
  return { columns, pageSize: columns * (height >= 790 ? 5 : 4) };
}

function Choices({
  state,
  loadCards,
  selection,
  setSelection,
  choose
}: Pick<Props, "state" | "loadCards"> & {
  selection: typeof initialSelection;
  setSelection: (next: typeof initialSelection) => void;
  choose: (card: PaniniAlbumCard) => void;
}) {
  const t = useTranslations("collectionUi.prestige");
  const { query, rarity, offset } = selection;
  const gridId = useId();
  const [{ columns, pageSize }, setLayout] = useState(pickerLayout);
  useEffect(() => {
    const resize = () => setLayout(pickerLayout());
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const page = Math.floor(offset / pageSize) + 1;
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<PaniniAlbumCardPage | null>();

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        void loadCards({
          license: state.key,
          query,
          rarity,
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
  }, [state.key, loadCards, query, rarity, page, pageSize, retry]);
  const cards = result?.items.filter(
    card =>
      card.owned &&
      (state.stage === 3 ||
        (card.countsForCompletion !== false && card.id !== state.first))
  );
  return (
    <>
      <div className="yk-prestige-tools">
        <input
          type="search"
          className="yk-input w-full"
          aria-label={t("search")}
          placeholder={t("search")}
          value={query}
          onChange={event => {
            setSelection({
              ...selection,
              query: event.target.value,
              offset: 0
            });
            setResult(undefined);
          }}
        />
        <div role="group" aria-label={t("filterRarity")}>
          {["", "LR", "SSR", "SR", "R", "C"].map(value => (
            <button
              type="button"
              key={value}
              aria-pressed={rarity === value}
              onClick={() => {
                if (value === rarity) return;
                setResult(undefined);
                setSelection({ ...selection, rarity: value, offset: 0 });
              }}
            >
              {value || t("anyRarity")}
            </button>
          ))}
        </div>
      </div>
      <div id={gridId} className="yk-prestige-results">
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
        ) : cards?.length ? (
          <div
            className="yk-prestige-options"
            key={page}
            style={{
              gridTemplateColumns: `repeat(${Math.min(columns, cards.length)}, minmax(0, 164px))`
            }}
          >
            {cards.map(card => (
              <button
                type="button"
                key={card.id}
                disabled={
                  state.stage === 3 && card.rarity === "LR" && card.shiny
                }
                aria-label={t("preview", { name: card.name })}
                onClick={() => choose(card)}
              >
                <CardShell interactive={false}>
                  <YokaiCard
                    {...card}
                    {...(state.stage === 3
                      ? { prestige: true, prestigeStage: state.stage }
                      : {})}
                    animated={false}
                  />
                </CardShell>
              </button>
            ))}
          </div>
        ) : (
          <p>{t("empty")}</p>
        )}
      </div>
      {result && result.total > pageSize && (
        <Pagination
          scrollTargetId={gridId}
          page={page}
          pageCount={Math.ceil(result.total / pageSize)}
          onPageChange={n => {
            setResult(undefined);
            setSelection({ ...selection, offset: (n - 1) * pageSize });
          }}
        />
      )}
    </>
  );
}

function PrestigeGuide() {
  const t = useTranslations("collectionUi.prestige.guide");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="yk-request-info"
        type="button"
        aria-label={t("open")}
        title={t("open")}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          aria-hidden="true"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 11v6M12 7v.5" strokeWidth="2.5" />
        </svg>
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("title")}
        className="yk-request-guide yk-prestige-guide"
      >
        <div className="yk-request-guide-content">
          <p className="yk-request-guide-example">{t("intro")}</p>
          <ol className="yk-prestige-guide-steps">
            {(
              [
                [1, "first"],
                [2, "elite"],
                [3, "master"]
              ] as const
            ).map(([stage, topic]) => (
              <li key={topic} data-stage={stage}>
                <h3>
                  <PrestigeEmblem stage={stage} />
                  {t(`${topic}.title`)}
                </h3>
                <YokaiCard
                  name="Sasuke Uchiha"
                  anime="Naruto"
                  category="ANIME/MANGA"
                  image="https://api.yokkai-collec.com/storage/v1/object/public/card-images/d176b66e5ff7f769ba1d62314f74a6497e0f0f33e1ad8c3b5492fb6dff7bcff0-c6f1e7f3-c0f0-46f4-b9da-9410dd1f699b"
                  rarity="LR"
                  prestige
                  prestigeStage={stage}
                  isEvolved={stage >= 2}
                  masterCard={
                    stage === 3
                      ? { cardId: "prestige-guide", frame: "solstice" }
                      : undefined
                  }
                />
                <p>{t.rich(`${topic}.body`, rewardTerms)}</p>
              </li>
            ))}
          </ol>
          <p className="yk-prestige-guide-skip">{t("limits")}</p>
          {(["trade", "auction", "lost", "money"] as const).map(topic => (
            <details key={topic}>
              <summary>{t(`${topic}.title`)}</summary>
              <p>{t(`${topic}.body`)}</p>
            </details>
          ))}
        </div>
      </Modal>
    </>
  );
}

export function BinderPrestigePanel({
  state,
  binderName,
  previewBoard,
  firstCardName,
  loadCards,
  onAdvance = advance,
  onSetMasterCard = setMaster,
  onUpdate,
  refresh
}: Props) {
  const t = useTranslations("collectionUi.prestige");
  const titles = useTranslations("playerTitles.names");
  const masterTitle =
    state.masterTitleId && titles.has(state.masterTitleId)
      ? titles(state.masterTitleId)
      : undefined;
  const detailsId = useId();
  const master = state.stage === 3 ? state.masterCard : null;
  const [expanded, setExpanded] = useState(false);
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState(initialSelection);
  const [chosen, setChosen] = useState<PaniniAlbumCard>();
  const [board, setBoard] = useState<PrestigeStage>();
  const [recap, setRecap] = useState(false);
  const [reveal, setReveal] = useState<"prestige" | "master">();
  useEffect(() => {
    if (!reveal) return;
    const timeout = window.setTimeout(() => setReveal(undefined), 2500);
    return () => window.clearTimeout(timeout);
  }, [reveal]);
  const [highlight, setHighlight] = useState(false);
  useEffect(() => {
    if (!highlight) return;
    const timeout = window.setTimeout(() => setHighlight(false), 1200);
    return () => window.clearTimeout(timeout);
  }, [highlight]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const { stage } = state;
  const maxStage = state.maxStage ?? prestigeLimit(state);
  const ready = state.ready && stage < maxStage;
  if (stage > 0 && !prestigeActive(state)) {
    return (
      <section className="yk-prestige yk-prestige-paused" role="status">
        <div className="yk-prestige-caption">
          <strong>{t("prestigePaused")}</strong>
          <PrestigeGuide />
        </div>
        <span>
          {state.owned} / {state.total}
        </span>
        <progress
          max={state.total}
          value={state.owned}
          aria-label={t("classic")}
        />
        <p>{t("prestigeResume")}</p>
      </section>
    );
  }
  const choosingMaster = stage === 3 && !!state.worldRank && !state.masterCard;
  const needsCard = stage === 0 || choosingMaster;
  const nextRank = stage + 1;
  const ranks = [1, 2, 3] as const;
  const steps = [
    [state.owned, state.total],
    [state.lrInfinity, state.lr],
    state.ssr ? [state.ssrInfinity, state.ssr] : [state.lrInfinity, state.lr]
  ];
  const labels = [t("classic"), t("lr"), t(state.ssr ? "ssr" : "lr")];
  const rewards = [
    t.rich("first", rewardTerms),
    t.rich("lrReward", rewardTerms),
    t.rich("all", rewardTerms)
  ];
  const masterReward = t.rich("master", rewardTerms);
  function karasLabel(index: number) {
    const amount = state.karas?.[index];
    if (amount === undefined) return null;
    const paid = state.settled?.[ranks[index]];
    if (paid) return t("karaPaid", { amount: paid });
    if (index === 0 && amount === 0 && state.total <= 5)
      return t("karaInfinity");
    if (amount === 0) return t(index === 0 ? "karaCategory" : "karaIncluded");
    if (paid === 0) return t("karaPast");
    return t("karaReward", { amount });
  }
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
      if (
        choosingMaster &&
        chosen &&
        updated.masterCard?.cardId === chosen.id
      ) {
        setReveal("master");
      }
      if (updated.stage > stage) {
        if (updated.stage === 1 && chosen) setReveal("prestige");
        setExpanded(false);
        setHighlight(false);
        setRecap(true);
      }
      onUpdate(updated);
    } catch {
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="yk-prestige"
      data-highlight={highlight || undefined}
      data-stage={stage}
      aria-label={t("title")}
    >
      <div className="yk-prestige-summary">
        <div className="yk-prestige-caption">
          <button
            type="button"
            className="yk-prestige-toggle"
            aria-expanded={expanded}
            aria-controls={detailsId}
            onClick={() => setExpanded(value => !value)}
          >
            <PrestigeEmblem stage={stage} />
            <span aria-live="polite">
              <strong>{stage ? t("rank" + stage) : t("title")}</strong>
              {stage === 0 && !expanded && <small>{t("firstHint")}</small>}
            </span>
            <svg
              aria-hidden="true"
              className="yk-prestige-chevron"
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
          <PrestigeGuide />
        </div>
        {stage !== 0 && (
          <MasterRecord
            banner
            stage={stage}
            state={state}
            onRanking={setBoard}
          />
        )}
        {choosingMaster && (
          <Button
            className="yk-master-open"
            onClick={() => {
              setChosen(undefined);
              setFailed(false);
              setSelection(initialSelection);
              setOpen(true);
            }}
          >
            <svg
              aria-hidden="true"
              width="17"
              height="17"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinejoin="round"
            >
              <rect x="6" y="2" width="11" height="15" rx="2" />
              <path d="M3 5v11q0 3 3 3h8" />
              <path
                d="m11.5 5 1.1 3.4 2.4 1.1-2.4 1.1-1.1 3.4-1.1-3.4L8 9.5l2.4-1.1Z"
                fill="currentColor"
                stroke="none"
              />
            </svg>
            {t("chooseMaster")}
          </Button>
        )}
        <div className="yk-prestige-head">
          {stage >= maxStage ? (
            stage === 3 && !state.worldRank ? (
              <span>✓ 3/3</span>
            ) : null
          ) : (
            <Button
              className="yk-prestige-action"
              variant={ready ? "primary" : "secondary"}
              onClick={() => {
                setChosen(undefined);
                setFailed(false);
                setSelection(initialSelection);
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
      <div className="yk-prestige-details" id={detailsId} hidden={!expanded}>
        <ol>
          {steps.map(([current, total], i) =>
            i >= maxStage ? null : (
              <li
                key={i}
                data-stage={ranks[i]}
                data-step={
                  stage > i ? "done" : nextRank === i + 1 ? "next" : "locked"
                }
              >
                <div>
                  <PrestigeEmblem stage={ranks[i]} />
                  <strong>{t("rank" + (i + 1))}</strong>
                  {stage > i && (
                    <svg
                      className="yk-prestige-check"
                      aria-hidden="true"
                      width="20"
                      height="20"
                      viewBox="0 0 20 20"
                    >
                      <circle cx="10" cy="10" r="10" fill="currentColor" />
                      <path
                        d="m5.8 10.1 2.9 2.8 5.5-5.8"
                        fill="none"
                        stroke="#291c08"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                  {stage <= i && <b>{current + " / " + total}</b>}
                </div>
                <span>{labels[i]}</span>
                <progress
                  max={total}
                  value={stage > i ? total : current}
                  aria-label={t("rank" + (i + 1))}
                />
                {i === 0 ? (
                  <small>
                    {stage === 0
                      ? rewards[0]
                      : t.rich("firstReward", rewardTerms)}
                    {state.first &&
                      (firstCardName || state.firstCard?.name) && (
                        <b>
                          {t("firstPick", {
                            name: firstCardName ?? state.firstCard?.name ?? ""
                          })}
                        </b>
                      )}
                  </small>
                ) : (
                  <small>
                    {stage === 3 && i === 2 ? masterReward : rewards[i]}
                    {i === 2 && masterTitle && (
                      <b>
                        {t(stage === 3 ? "titleUnlocked" : "masterTitle", {
                          title: masterTitle
                        })}
                      </b>
                    )}
                  </small>
                )}
                <footer className="yk-stage-stats">
                  {state.karas?.[i] != null && (
                    <small className="yk-stage-reward">
                      {(state.settled?.[ranks[i]] ?? state.karas[i]) > 0 && (
                        <span className="yk-karas-gem" aria-hidden="true" />
                      )}
                      {karasLabel(i)}
                    </small>
                  )}
                  {stage > i && (
                    <MasterRecord
                      compact
                      stage={ranks[i]}
                      state={state}
                      onRanking={setBoard}
                    />
                  )}
                </footer>
              </li>
            )
          )}
        </ol>
        {maxStage < 3 && (
          <p>{t(maxStage === 1 ? "singleLimit" : "sizeLimit")}</p>
        )}
        {master && !master.owned && (
          <p>
            {t("selectedMaster", { name: master.name })} {t("recover")}
          </p>
        )}
      </div>
      {reveal && chosen && (
        <CardFrameReveal
          card={chosen}
          master={reveal === "master"}
          onClose={() => setReveal(undefined)}
        />
      )}
      {!reveal && recap && stage !== 0 && (
        <PrestigeRecap
          onRanking={setBoard}
          stage={stage}
          state={state}
          binderName={binderName}
          masterTitle={stage === 3 ? masterTitle : undefined}
          reward={
            stage === 1 && chosen
              ? t.rich("firstUnlocked", { ...rewardTerms, name: chosen.name })
              : stage === 2
                ? rewards[1]
                : masterReward
          }
          goal={
            stage === 3
              ? t("collectMaster")
              : stage < maxStage
                ? t("rank" + nextRank) + " · " + labels[nextRank - 1]
                : undefined
          }
          onClose={() => {
            setRecap(false);
            setChosen(undefined);
            setHighlight(true);
          }}
        />
      )}
      {board && (
        <PrestigeLeaderboard
          binderKey={state.key}
          binderName={binderName}
          initialStage={board}
          maxStage={maxStage}
          previewBoard={previewBoard}
          onClose={() => setBoard(undefined)}
        />
      )}
      {(stage < maxStage || choosingMaster) && (
        <Modal
          open={open}
          title={choosingMaster ? t("chooseMaster") : t("rank" + nextRank)}
          className={
            needsCard && !chosen && !failed && (ready || choosingMaster)
              ? `yk-prestige-modal yk-prestige-picker${state.total <= 6 ? " yk-prestige-small" : ""}`
              : "yk-prestige-modal"
          }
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
                <p>
                  {t(
                    maxStage === 1
                      ? "requirementsSingle"
                      : maxStage === 2
                        ? "requirementsElite"
                        : state.total < 10
                          ? "requirementsKpop"
                          : "requirements"
                  )}
                </p>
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
                  selection={selection}
                  setSelection={setSelection}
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
                      prestigeStage={choosingMaster ? 3 : undefined}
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

function CardFrameReveal({
  card,
  master,
  onClose
}: {
  card: PaniniAlbumCard;
  master: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("collectionUi.prestige");
  const title = t(master ? "masterCard" : "firstCard");
  return (
    <Modal
      open
      hideTitle
      className="yk-frame-reveal"
      title={title + " · " + card.name}
      onClose={onClose}
    >
      <div
        className="yk-frame-scene"
        data-frame-award={master ? "master" : "prestige"}
      >
        <div className="yk-frame-layers" aria-hidden="true">
          <div className="yk-frame-before">
            <YokaiCard
              {...card}
              prestige={master}
              masterCard={undefined}
              prestigeStage={master ? 3 : undefined}
              animated={false}
            />
          </div>
          <div className="yk-frame-after">
            <YokaiCard
              {...card}
              prestige
              prestigeStage={master ? 3 : undefined}
              masterCard={
                master ? { cardId: card.id, frame: "solstice" } : undefined
              }
            />
          </div>
          <div className="yk-frame-beam" />
        </div>
        <div className="yk-frame-caption">
          <PrestigeEmblem stage={master ? 3 : 1} />
          <strong>{title}</strong>
        </div>
      </div>
    </Modal>
  );
}

function PrestigeRecap({
  state,
  stage,
  binderName,
  reward,
  masterTitle,
  goal,
  onRanking,
  onClose
}: {
  state: BinderPrestige;
  stage: 1 | 2 | 3;
  binderName: string;
  reward: ReactNode;
  masterTitle?: string;
  goal?: string;
  onRanking: (stage: PrestigeStage) => void;
  onClose: () => void;
}) {
  const t = useTranslations("collectionUi.prestige");
  const rank = t("rank" + stage);
  return (
    <Modal
      open
      hideTitle
      className="yk-rank-recap"
      title={rank}
      onClose={onClose}
    >
      <div className="yk-rank-art" aria-hidden="true">
        <div className="yk-rank-orbit" />
        <PrestigeEmblem stage={stage} />
        {Array.from({ length: 12 }, (_, i) => (
          <i
            key={i}
            style={{
              rotate: i * 30 + "deg",
              animationDelay: 240 + (i % 3) * 70 + "ms"
            }}
          />
        ))}
      </div>
      <div className="yk-rank-copy">
        <small>
          {binderName} · {t("newRank")}
        </small>
        <strong>{rank}</strong>
        <p>{reward}</p>
        {masterTitle && (
          <p>
            <b>{t("titleUnlocked", { title: masterTitle })}</b>
          </p>
        )}
      </div>
      <div className="yk-rank-stats">
        <MasterRecord
          banner
          state={state}
          stage={stage}
          onRanking={onRanking}
        />
      </div>
      {goal && (
        <div className="yk-rank-next">
          <small>{t("nextGoal")}</small>
          <p>{goal}</p>
        </div>
      )}
      <Button onClick={onClose}>{t("continue")}</Button>
    </Modal>
  );
}

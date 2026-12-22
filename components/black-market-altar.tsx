"use client";

import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
  type RefObject
} from "react";
import {
  readDealSession,
  saveDealSession,
  clearDealSession
} from "@/lib/ui/deal-session";
import { useFormatter, useTranslations } from "next-intl";
import { CardCinematic } from "@/components/card-cinematic";
import { formatLicenseName } from "@/lib/ui/license-name";
import { useSfx } from "@/hooks/use-sfx";
import { CardShell } from "@/components/card-shell";
import { YokaiCard, GRID_CARD_IMAGE_SIZES } from "@/components/yokai-card";
import { Button, Modal } from "@/components/ui";
import { invalidatePlayerSnapshots, type Card } from "@/lib/data/cards";
import { createClient } from "@/utils/supabase/client";
import "@/styles/black-market-altar.css";

type Tier = "LR" | "SSR";
type Instance = {
  instanceId: string;
  obtainedAt: string;
  shiny: boolean;
  isEvolved: boolean;
  firstLrCopy?: "mint" | "legacy" | null;
  customImageUrl?: string | null;
};
type Group = Card & { copies: number; instances: Instance[] };
type Copy = Card & Instance & { copies: number; evolvable: number };
type Prize = Card &
  Pick<Instance, "instanceId" | "firstLrCopy"> & { isNew: boolean };
type Receipt = {
  id: string;
  createdAt: string;
  offerings: (Pick<
    Instance,
    "instanceId" | "shiny" | "isEvolved" | "firstLrCopy"
  > & { id: string; name: string })[];
  reward: Prize;
};
type Options = { categories: string[]; licenses: string[]; total: number };
type Page = Options & { cards: Group[]; hasMore: boolean };
const defaultFilters = {
  search: "",
  category: "",
  license: "",
  order: "recent",
  duplicates: false
};
type Filters = typeof defaultFilters;
type Draft = { filters: Filters; selected: Copy[]; page: number };
const emptyDraft: Draft = { filters: defaultFilters, selected: [], page: 0 };

export type DealDraft = { tier: Tier; drafts: Record<Tier, Draft> };
const initialDeal: DealDraft = {
  tier: "LR",
  drafts: { LR: emptyDraft, SSR: emptyDraft }
};

// Automatic picks must never spend a special copy. The player can still
// select one explicitly by checking that exact instance in the picker.
function isOrdinary(item: Instance) {
  return !item.firstLrCopy && !item.shiny && !item.isEvolved;
}

function quickCopy(group: Group, picks: Copy[]) {
  if (group.copies - picks.length <= 1) return;
  return group.instances.find(
    item =>
      isOrdinary(item) &&
      !picks.some(pick => pick.instanceId === item.instanceId)
  );
}

function ObtainedAt({ card }: { card: Instance }) {
  const format = useFormatter();
  const t = useTranslations("blackMarket.altar");
  const date = new Date(card.obtainedAt);
  return (
    <time
      className="yk-altar-caption"
      dateTime={card.obtainedAt}
      title={t("obtained", {
        date: format.dateTime(date, {
          dateStyle: "medium",
          timeStyle: "medium"
        })
      })}
    >
      {format.dateTime(date, { day: "2-digit", month: "short" })} ·{" "}
      {format.dateTime(date, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
      })}
    </time>
  );
}

function Artwork({ card }: { card: Copy | Prize }) {
  return (
    <CardShell interactive={false}>
      <YokaiCard
        {...card}
        animated={false}
        imageSizes={GRID_CARD_IMAGE_SIZES}
      />
    </CardShell>
  );
}

const dealDuration = 2450;

function CardFan({
  selected,
  onRemove,
  dealing = false
}: {
  selected: Copy[];
  onRemove?: (card: Copy) => void;
  dealing?: boolean;
}) {
  const t = useTranslations("blackMarket.altar");
  return (
    <div
      className="yk-deal"
      data-dealing={dealing || undefined}
      style={{ "--deal-duration": dealDuration + "ms" } as CSSProperties}
    >
      {[0, 1, 2].map(i => {
        const card = selected[i];
        return (
          <div key={i} className="yk-deal-slot">
            {card ? (
              onRemove ? (
                <button
                  key={card.instanceId}
                  className="yk-deal-card"
                  type="button"
                  aria-label={t("remove", { name: card.name })}
                  onClick={() => onRemove(card)}
                >
                  <Artwork card={card} />
                  <span aria-hidden="true">×</span>
                </button>
              ) : (
                <Artwork card={card} />
              )
            ) : (
              <span className="yk-deal-back" aria-hidden="true" />
            )}
          </div>
        );
      })}
      {dealing && <div className="yk-deal-mystery" aria-hidden="true" />}
    </div>
  );
}

function asCopy(group: Group, item: Instance): Copy {
  const { instances, ...card } = group;
  return {
    ...card,
    ...item,
    image: item.customImageUrl || card.image,
    evolvable: instances.filter(
      other => !other.isEvolved && other.shiny === item.shiny
    ).length
  };
}

function Traits({
  item
}: {
  item: Pick<Instance, "firstLrCopy" | "shiny" | "isEvolved">;
}) {
  const t = useTranslations("blackMarket.altar");
  return (
    <span className="yk-altar-traits">
      {item.firstLrCopy && <b>№ 1</b>}
      {item.shiny && <b>Shiny</b>}
      {item.isEvolved && <b>{t("evolved")}</b>}
    </span>
  );
}

function Warnings({ cards }: { cards: Copy[] }) {
  const t = useTranslations("blackMarket.altar");
  const reserved = cards.filter(
    c => c.rarity === "LR" && (c.firstLrCopy || c.shiny)
  );
  const normal = cards.filter(
    c => !c.isEvolved && (c.rarity === "LR" || !c.shiny)
  );
  return (
    <>
      {reserved.length > 0 && (
        <p className="yk-altar-last">
          {t("rareSacrifice", {
            names: reserved
              .map(
                c =>
                  c.name +
                  (c.shiny ? " Shiny" : "") +
                  (c.firstLrCopy ? " № 1" : "")
              )
              .join(", ")
          })}
        </p>
      )}
      {normal.map((card, index) => {
        const matches = (c: Copy) => c.id === card.id && c.shiny === card.shiny;
        const threshold = card.rarity === "LR" ? 3 : 5;
        const left = card.evolvable - normal.filter(matches).length;
        if (
          normal.findIndex(matches) !== index ||
          card.evolvable < threshold ||
          left >= threshold
        )
          return null;
        return (
          <p className="yk-altar-caution" key={card.instanceId}>
            {t("loseEvolution", {
              name: card.name + (card.shiny ? " Shiny" : ""),
              left,
              threshold
            })}
          </p>
        );
      })}
    </>
  );
}

function CopyPicker({
  group,
  selected,
  keepOne,
  onClose,
  onApply
}: {
  group: Group;
  selected: Copy[];
  keepOne: boolean;
  onClose: () => void;
  onApply: (next: Copy[]) => void;
}) {
  const t = useTranslations("blackMarket.altar");
  const other = selected.filter(c => c.id !== group.id);
  const prior = selected.filter(c => c.id === group.id);
  const limit = Math.min(
    group.instances.length,
    3 - other.length,
    group.copies - Number(keepOne)
  );
  const [chosen, setChosen] = useState(() =>
    prior.length
      ? group.instances
          .filter(i => prior.some(c => c.instanceId === i.instanceId))
          .slice(0, limit)
      : group.instances.filter(isOrdinary).slice(0, Math.min(limit, 1))
  );
  const available = group.instances.find(
    i => isOrdinary(i) && !chosen.includes(i)
  );
  const picks = chosen.map(item => asCopy(group, item));
  const n = chosen.length;
  const remaining = group.copies - n;
  return (
    <Modal open onClose={onClose} className="yk-altar-modal" title={group.name}>
      <div className="yk-altar-quantity">
        <div>
          <strong>{t("quantity")}</strong>
          <p>
            {t("available", {
              count: group.instances.length,
              total: group.copies
            })}
          </p>
        </div>
        <div role="group" aria-label={t("quantity")}>
          <button
            type="button"
            aria-label={t("minus")}
            disabled={!n}
            onClick={() => setChosen(chosen.slice(0, -1))}
          >
            −
          </button>
          <output>{n}</output>
          <button
            type="button"
            aria-label={t("plus")}
            disabled={!available || n >= limit}
            onClick={() => available && setChosen([...chosen, available])}
          >
            +
          </button>
        </div>
      </div>
      <p>{t("pickCopies", { limit })}</p>
      {group.instances.some(item => !isOrdinary(item)) && (
        <p className="yk-deal-manual">{t("manualSpecial")}</p>
      )}
      <div className="yk-altar-instances">
        {group.instances.map(item => {
          const active = chosen.includes(item);
          return (
            <label key={item.instanceId}>
              <input
                type="checkbox"
                checked={active}
                disabled={!active && n >= limit}
                onChange={() =>
                  setChosen(
                    active ? chosen.filter(i => i !== item) : [...chosen, item]
                  )
                }
              />
              <ObtainedAt card={item} />
              <Traits item={item} />
            </label>
          );
        })}
      </div>
      <div aria-live="polite">
        <p>
          <strong>{t("remaining", { count: remaining })}</strong>
        </p>
        {keepOne && <p>{t("keepOne")}</p>}
        <Warnings cards={picks} />
      </div>
      <div className="yk-altar-confirm">
        <Button variant="secondary" onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button
          disabled={!n && !prior.length}
          onClick={() => {
            onClose();
            onApply([...other, ...picks]);
          }}
        >
          {!n && prior.length
            ? t("removeGroup")
            : t("applyCopies", { count: n || 1 })}
        </Button>
      </div>
    </Modal>
  );
}

function RewardBadge({ prize }: { prize: Prize }) {
  const t = useTranslations("blackMarket.altar");
  return (
    <span className="yk-altar-badge" data-new={prize.isNew}>
      {t(prize.isNew ? "newCard" : "duplicate")}
    </span>
  );
}

export function History({ onClose }: { onClose: () => void }) {
  const t = useTranslations("blackMarket.altar");
  const format = useFormatter();
  const [page, setPage] = useState(0);
  const [entries, setEntries] = useState<Receipt[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const { error, data } = await createClient()
          .rpc("get_my_black_market_sacrifices", { p_offset: page * 10 })
          .abortSignal(controller.signal);
        if (error || !data) throw error;
        if (!controller.signal.aborted) setEntries(data as Receipt[]);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [page, attempt]);
  function go(next: number) {
    setEntries(undefined);
    setFailed(false);
    setPage(next);
    setAttempt(i => i + 1);
  }
  return (
    <Modal
      open
      onClose={onClose}
      title={t("history")}
      className="yk-altar-modal yk-altar-ledger"
    >
      {failed ? (
        <>
          <p role="alert">{t("historyFailed")}</p>
          <Button onClick={() => go(page)}>{t("retry")}</Button>
        </>
      ) : !entries ? (
        <p role="status">{t("loading")}</p>
      ) : (
        <>
          {!entries.length && <p>{t("noHistory")}</p>}
          {entries.slice(0, 10).map(entry => (
            <article className="yk-altar-receipt" key={entry.id}>
              <time dateTime={entry.createdAt}>
                {format.dateTime(new Date(entry.createdAt), {
                  dateStyle: "medium",
                  timeStyle: "short"
                })}
              </time>
              <div className="yk-receipt-exchange">
                <div className="yk-receipt-given">
                  <h3>{t("given")}</h3>
                  <ul>
                    {entry.offerings.map((c, index) => {
                      const same = (o: Receipt["offerings"][number]) =>
                        o.id === c.id &&
                        o.isEvolved === c.isEvolved &&
                        o.shiny === c.shiny &&
                        o.firstLrCopy === c.firstLrCopy;
                      if (entry.offerings.findIndex(same) !== index)
                        return null;
                      const count = entry.offerings.filter(same).length;
                      return (
                        <li key={c.instanceId}>
                          {c.name} {count > 1 && <>×{count} </>}
                          <Traits item={c} />
                        </li>
                      );
                    })}
                  </ul>
                </div>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M3 12h18m-7-7 7 7-7 7" />
                </svg>
                <div className="yk-receipt-received">
                  <div>
                    <h3>{t("received")}</h3>
                    <strong>
                      {entry.reward.rarity} · {entry.reward.name}
                    </strong>
                    <RewardBadge prize={entry.reward} />
                  </div>
                  <Artwork card={entry.reward} />
                </div>
              </div>
            </article>
          ))}
          {(page > 0 || entries.length > 10) && (
            <div className="yk-altar-pages">
              <Button
                variant="secondary"
                disabled={!page}
                onClick={() => go(page - 1)}
              >
                {t("previous")}
              </Button>
              <span>{page + 1}</span>
              <Button
                variant="secondary"
                disabled={entries.length <= 10}
                onClick={() => go(page + 1)}
              >
                {t("next")}
              </Button>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function InventoryPage({
  tier,
  filters,
  onOptions,
  page,
  selected,
  onApply,
  onPage
}: {
  tier: Tier;
  filters: Filters;
  onOptions: (options: Options) => void;
  page: number;
  selected: Copy[];
  onApply: (next: Copy[]) => void;
  onPage: (page: number) => void;
}) {
  const t = useTranslations("blackMarket.altar");
  const { search, category, license, order, duplicates } = filters;
  const [group, setGroup] = useState<Group>();
  const [data, setData] = useState<Page>();
  // Keep the visible page and its draft intact until the next read succeeds.
  const [requested, setRequested] = useState<number>();
  const target = requested ?? page;
  const delay = requested === undefined && search ? 240 : 0;
  const commitPage = useEffectEvent((next: number) => {
    if (next !== page) onPage(next);
  });
  const [failure, setFailure] = useState<"closed" | "loadFailed">();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data: result, error } = await createClient()
          .rpc("list_black_market_sacrifices", {
            p_rarity: tier,
            p_search: search.trim(),
            p_category: category,
            p_license: license,
            p_order: order,
            p_duplicates: duplicates,
            p_offset: target * 12
          })
          .abortSignal(controller.signal);
        if (!active) return;
        if (error || !result)
          setFailure(
            error?.message === "BLACK_MARKET_NOT_OPEN" ? "closed" : "loadFailed"
          );
        else {
          const pageData = result as Page;
          const last = Math.max(0, Math.ceil(pageData.total / 12) - 1);
          if (target > last) {
            setRequested(last);
            return;
          }
          setData(pageData);
          commitPage(target);
          onOptions({
            categories: pageData.categories,
            licenses: pageData.licenses,
            total: pageData.total
          });
        }
      } catch {
        if (active) setFailure("loadFailed");
      }
    }, delay);
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [
    tier,
    search,
    category,
    license,
    order,
    duplicates,
    target,
    delay,
    attempt,
    onOptions
  ]);
  const loading = target !== page && !failure;
  const retry = failure && (
    <div role="alert">
      <p>{t(failure)}</p>
      <Button
        variant="secondary"
        onClick={() => {
          setFailure(undefined);
          setAttempt(n => n + 1);
        }}
      >
        {t("retry")}
      </Button>
    </div>
  );
  if (!data) return retry ?? <p role="status">{t("loading")}</p>;
  function navigate(next: number) {
    if (loading) return;
    if (next === requested) setAttempt(n => n + 1);
    setFailure(undefined);
    setRequested(next);
  }
  return (
    <>
      {data.cards.length === 0 ? (
        <p role="status">
          {search || category || license || duplicates
            ? t("noResults")
            : t("empty", { rarity: tier })}
        </p>
      ) : (
        <div
          className="yk-altar-grid"
          aria-busy={loading}
          inert={loading}
          data-paged={data.total > 12 || undefined}
        >
          {data.cards.map(card => {
            const picks = selected.filter(c => c.id === card.id);
            const preview = picks[0] ?? asCopy(card, card.instances[0]);
            const quick = quickCopy(card, picks);
            return (
              <div className="yk-deal-item" key={card.id}>
                <button
                  type="button"
                  aria-pressed={picks.length > 0}
                  aria-haspopup="dialog"
                  className="yk-altar-card"
                  disabled={!picks.length && selected.length === 3}
                  aria-label={t("choose", {
                    name: card.name,
                    number: card.copies
                  })}
                  onClick={() => setGroup(card)}
                >
                  <Artwork card={preview} />
                  {picks.length > 0 && (
                    <span className="yk-altar-mark" aria-hidden="true">
                      ✓ ×{picks.length}
                    </span>
                  )}
                </button>
                <div className="yk-deal-meta">
                  <span className="yk-altar-card-info">
                    {card.instances.some(c => c.firstLrCopy) && (
                      <span className="yk-altar-first">№ 1</span>
                    )}
                    {card.copies > card.instances.length && (
                      <span className="yk-altar-caption">
                        {t("ready", { count: card.instances.length })}
                      </span>
                    )}
                    <span
                      className="yk-altar-count"
                      aria-label={t("owned", { count: card.copies })}
                    >
                      ×{card.copies}
                    </span>
                  </span>
                  {quick && (
                    <button
                      className="yk-deal-quick"
                      type="button"
                      disabled={selected.length >= 3}
                      title={t("quick", { name: card.name })}
                      aria-label={t("quick", { name: card.name })}
                      onClick={() =>
                        onApply([...selected, asCopy(card, quick)])
                      }
                    >
                      <svg
                        aria-hidden="true"
                        width="17"
                        height="17"
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                      >
                        <path d="M4 10h12M10 4v12" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {group && (
        <CopyPicker
          group={group}
          selected={selected}
          keepOne={duplicates}
          onClose={() => setGroup(undefined)}
          onApply={onApply}
        />
      )}
      {(page > 0 || data.hasMore) && (
        <div className="yk-altar-pages" aria-busy={loading}>
          <Button
            variant="secondary"
            disabled={!page}
            aria-disabled={!page || loading}
            onClick={() => navigate(page - 1)}
          >
            {t("previous")}
          </Button>
          <span role="status">
            {t("pageOf", {
              page: page + 1,
              total: Math.max(page + 1, Math.ceil(data.total / 12))
            })}
          </span>
          <Button
            variant="secondary"
            disabled={!data.hasMore}
            aria-disabled={!data.hasMore || loading}
            onClick={() => navigate(page + 1)}
          >
            {t("next")}
          </Button>
        </div>
      )}
      {retry}
    </>
  );
}

function MobileSelection({
  toolbar,
  selected,
  onRemove,
  onClear,
  onReview
}: {
  toolbar: RefObject<HTMLDivElement | null>;
  selected: Copy[];
  onRemove: (card: Copy) => void;
  onClear: () => void;
  onReview: () => void;
}) {
  const t = useTranslations("blackMarket.altar");
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const heading = toolbar.current;
    if (!heading) return;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(!entry.isIntersecting && entry.boundingClientRect.top < 0);
    });
    observer.observe(heading);
    return () => observer.disconnect();
  }, [toolbar]);
  if (!visible) return null;
  return (
    <div
      className="yk-deal-strip"
      role="group"
      aria-label={t("selectionTitle")}
    >
      <div className="yk-deal-thumbs">
        {selected.map(card => (
          <button
            type="button"
            key={card.instanceId}
            aria-label={t("remove", { name: card.name })}
            onClick={() => onRemove(card)}
          >
            <Artwork card={card} />
            <span aria-hidden="true">×</span>
          </button>
        ))}
      </div>
      <button type="button" className="yk-deal-review" onClick={onReview}>
        {t("viewDeal")} · {selected.length}/3
      </button>
      <button
        type="button"
        className="yk-deal-clear"
        onClick={onClear}
        aria-label={t("clearSelection")}
      >
        {t("clearShort")}
      </button>
    </div>
  );
}

type DealProps = {
  draft?: DealDraft;
  onDraftChange: (draft: DealDraft) => void;
  session?: string;
  closed: boolean;
  onHold: (hold: boolean, failed?: boolean) => void;
};

function persistDraft(session: string, draft: DealDraft) {
  function compact({ page, filters, selected }: Draft) {
    return { page, filters, ids: selected.map(item => item.instanceId) };
  }
  saveDealSession(session, {
    tier: draft.tier,
    LR: compact(draft.drafts.LR),
    SSR: compact(draft.drafts.SSR)
  });
}
type SavedTier = { filters: Filters; page: number; ids: string[] };
function validTier(saved: SavedTier) {
  return (
    Number.isSafeInteger(saved?.page) &&
    saved.page >= 0 &&
    saved.page <= 100000 &&
    Array.isArray(saved.ids) &&
    saved.ids.length <= 3 &&
    new Set(saved.ids).size === saved.ids.length &&
    saved.ids.every(
      id =>
        typeof id === "string" &&
        /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)
    ) &&
    typeof saved.filters?.duplicates === "boolean" &&
    [
      saved.filters.category,
      saved.filters.license,
      saved.filters.search,
      saved.filters.order
    ].every(v => typeof v === "string")
  );
}
function savedDeal(session: string) {
  const value = readDealSession(session) as
    { tier: Tier; LR: SavedTier; SSR: SavedTier } | undefined;
  return value &&
    (value.tier === "LR" || value.tier === "SSR") &&
    validTier(value.LR) &&
    validTier(value.SSR)
    ? value
    : undefined;
}

// Only filters and opaque IDs survive a route transition. Never trust cached
// ownership, eligible quantities or special variants when restoring the draft.
export default function DealPanel(props: DealProps) {
  const t = useTranslations("blackMarket.altar");
  const { session, onDraftChange } = props;
  const [saved] = useState(() =>
    session && !props.draft ? savedDeal(session) : undefined
  );
  const [restored, setRestored] = useState<{
    draft: DealDraft;
    changed: boolean;
  }>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!saved || !session) return;
    const controller = new AbortController();
    async function load() {
      if (!saved || !session) return;
      try {
        const ids = [...saved.LR.ids, ...saved.SSR.ids];
        const copies: Copy[] = [];
        if (ids.length) {
          const { data, error } = await createClient()
            .rpc("restore_black_market_deal", { p_ids: ids })
            .abortSignal(controller.signal);
          if (error || !Array.isArray(data)) throw error;
          copies.push(...data);
        }
        if (controller.signal.aborted) return;
        const tierDraft = (tier: Tier): Draft => {
          const { page, filters, ids } = saved[tier];
          return {
            page,
            filters,
            selected: ids.flatMap(id =>
              copies.filter(
                copy => copy.rarity === tier && copy.instanceId === id
              )
            )
          };
        };
        const draft = {
          tier: saved.tier,
          drafts: { LR: tierDraft("LR"), SSR: tierDraft("SSR") }
        };
        const changed =
          ids.length !==
          draft.drafts.LR.selected.length + draft.drafts.SSR.selected.length;
        setRestored({ draft, changed });
        persistDraft(session, draft);
        onDraftChange(draft);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [saved, session, onDraftChange, attempt]);
  if (saved && !restored)
    return failed ? (
      <div role="alert">
        {t("loadFailed")}{" "}
        <Button
          onClick={() => {
            setFailed(false);
            setAttempt(i => i + 1);
          }}
        >
          {t("retry")}
        </Button>
      </div>
    ) : (
      <p role="status">{t("loading")}</p>
    );
  return (
    <DealContent
      {...props}
      draft={props.draft ?? restored?.draft}
      changed={restored?.changed}
      onDraftChange={draft => {
        if (session) persistDraft(session, draft);
        onDraftChange(draft);
      }}
    />
  );
}

function DealContent({
  draft = initialDeal,
  onDraftChange,
  closed,
  onHold,
  session,
  changed
}: DealProps & { changed?: boolean }) {
  const t = useTranslations("blackMarket.altar");
  const { tier, drafts } = draft;
  const [options, setOptions] = useState<Options>();
  const { selected, filters, page } = drafts[tier];
  function updateDraft(patch: Partial<Draft>) {
    onDraftChange({
      tier,
      drafts: { ...drafts, [tier]: { ...drafts[tier], ...patch } }
    });
  }
  function filter(patch: Partial<Filters>) {
    updateDraft({ filters: { ...filters, ...patch }, page: 0 });
    setFailure(undefined);
  }
  const dirty = !!(
    filters.search ||
    filters.category ||
    filters.license ||
    filters.order !== "recent" ||
    filters.duplicates
  );
  const setSelected = (cards: Copy[]) => updateDraft({ selected: cards });
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [prize, setPrize] = useState<Prize>();
  const [phase, setPhase] = useState<"deal" | "cinematic" | "summary">("deal");
  const { play, stopCardSounds } = useSfx();
  const intro = tier === "LR" ? "lr-reveal" : "ssr-reveal";
  useEffect(() => {
    if (!prize || phase !== "deal") return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const timer = window.setTimeout(
      () => {
        setPhase("cinematic");
        if (!reduced) play(intro);
      },
      reduced ? 0 : dealDuration
    );
    return () => window.clearTimeout(timer);
  }, [prize, phase, play, intro]);
  function showSummary() {
    stopCardSounds();
    setPhase("summary");
  }
  const [failure, setFailure] = useState<
    | "invalid"
    | "closed"
    | "noReward"
    | "failed"
    | "selectionUpdated"
    | undefined
  >(changed ? "selectionUpdated" : undefined);
  const stage = useRef<HTMLElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  function applySelection(cards: Copy[]) {
    if (
      lock.current ||
      cards.length > 3 ||
      new Set(cards.map(c => c.instanceId)).size !== cards.length
    )
      return;
    setFailure(undefined);
    setSelected(cards);
    if (cards.length === 3 && window.matchMedia("(max-width: 899px)").matches)
      stage.current?.scrollIntoView({ block: "start" });
  }
  function removeCopy(item: Copy) {
    applySelection(selected.filter(c => c.instanceId !== item.instanceId));
  }
  function clearSelection() {
    applySelection([]);
  }
  function reset() {
    updateDraft({ selected: [], page: 0 });
    setRevision(r => r + 1);
  }
  function close() {
    if (lock.current) return;
    if (prize && phase !== "summary") {
      showSummary();
      return;
    }
    setConfirm(false);
    if (prize) {
      setPhase("deal");
      setPrize(undefined);
      if (!closed) reset();
      else if (session) clearDealSession();
      onHold(false);
    }
  }
  async function confirmDeal() {
    if (closed || lock.current || selected.length !== 3 || prize) return;
    lock.current = true;
    onHold(true);
    setPending(true);
    setFailure(undefined);
    try {
      const { data, error } = await createClient().rpc(
        "sacrifice_black_market_cards",
        {
          p_ids: selected.map(c => c.instanceId),
          p_keep_one: filters.duplicates || lastCopies.length === 0
        }
      );
      if (error || !data) throw new Error(error?.message);
      // Keep the animation's cards in memory, but do not restore spent copies after a reload.
      if (session)
        persistDraft(session, {
          tier,
          drafts: {
            ...drafts,
            [tier]: { ...drafts[tier], page: 0, selected: [] }
          }
        });
      setPrize(data as Prize);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setFailure(
        code === "ALTAR_INVALID" || code === "ALTAR_LAST_COPY"
          ? "invalid"
          : code === "ALTAR_NO_REWARD"
            ? "noReward"
            : code === "BLACK_MARKET_NOT_OPEN"
              ? "closed"
              : "failed"
      );
      setConfirm(false);
      if (code !== "ALTAR_NO_REWARD") reset();
      onHold(false, true);
      stage.current?.scrollIntoView({ block: "start" });
    } finally {
      lock.current = false;
      setPending(false);
      invalidatePlayerSnapshots(["collection", "profile", "balance"]);
    }
  }
  const lastCopies = selected.filter(
    (c, i) =>
      selected.findIndex(s => s.id === c.id) === i &&
      selected.filter(s => s.id === c.id).length >= c.copies
  );

  const conflict =
    filters.duplicates && lastCopies.length > 0
      ? t("duplicatesConflict", {
          names: lastCopies.map(c => c.name).join(", ")
        })
      : null;
  const remaining = 3 - selected.length;
  return (
    <div className="yk-altar" data-tier={tier}>
      <section
        className="yk-altar-stage"
        ref={stage}
        aria-labelledby="altar-offer"
      >
        <div className="yk-deal-intro">
          <h2 id="altar-offer">
            {t.rich("description", {
              rarity: tier,
              grade: chunks => <strong>{chunks}</strong>
            })}
          </h2>
          {tier === "LR" ? (
            <p className="yk-altar-odds">
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <path d="M10 3c1.3 7 2 7.7 9 9-7 1.3-7.7 2-9 9-1.3-7-2-7.7-9-9 7-1.3 7.7-2 9-9ZM19 0l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
              </svg>
              {t("shortOdds")}
            </p>
          ) : (
            <p>{t("noRepeat")}</p>
          )}
        </div>
        <CardFan selected={selected} onRemove={removeCopy} />
        <div className="yk-altar-actions">
          {conflict ? (
            <p role="alert">{conflict}</p>
          ) : remaining > 0 ? (
            <div className="yk-deal-progress" role="status">
              {remaining === 3
                ? t("chooseFromCollection")
                : t("cardsLeft", { count: remaining })}
              <span aria-hidden="true">
                {[0, 1, 2].map(i => (
                  <span
                    key={i}
                    data-active={i < selected.length || undefined}
                  />
                ))}
              </span>
            </div>
          ) : (
            <Button
              className="yk-altar-submit"
              disabled={pending}
              onClick={() => setConfirm(true)}
            >
              {t("submit")}
            </Button>
          )}
          {selected.length > 0 && (
            <button
              type="button"
              className="yk-deal-clear"
              onClick={clearSelection}
            >
              {t("clearSelection")}
            </button>
          )}
          {failure && <p role="alert">{t(failure)}</p>}
        </div>
      </section>
      <section className="yk-altar-inventory" aria-labelledby="altar-inventory">
        {selected.length > 0 && (
          <MobileSelection
            toolbar={toolbar}
            selected={selected}
            onRemove={removeCopy}
            onClear={clearSelection}
            onReview={() => stage.current?.scrollIntoView({ block: "start" })}
          />
        )}
        <div ref={toolbar} className="yk-altar-toolbar">
          <div>
            <h2 id="altar-inventory">{t("inventory")}</h2>
            <p aria-live="polite">
              {options
                ? t("inventoryCount", {
                    count: options.total,
                    selected: selected.length
                  })
                : t("select")}
            </p>
          </div>
          <button
            type="button"
            className="yk-altar-history"
            aria-haspopup="dialog"
            onClick={() => setHistoryOpen(true)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="1.8"
            >
              <path d="M3 4v5h5M3 9a9 9 0 1 1 .6 7M12 7v5l3 2" />
            </svg>
            {t("history")}
          </button>
          <div role="group" className="yk-tabs" aria-label={t("tier")}>
            {(["LR", "SSR"] as const).map(value => (
              <button
                type="button"
                className="yk-tab"
                key={value}
                aria-pressed={tier === value}
                onClick={() => {
                  if (tier === value) return;
                  onDraftChange({ tier: value, drafts });
                  setOptions(undefined);
                  setFailure(undefined);
                }}
              >
                {value}
              </button>
            ))}
          </div>
        </div>
        <div className="yk-altar-filters">
          <div className="yk-altar-pair">
            <label className="yk-altar-search">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="10" cy="10" r="7" />
                <path d="m15 15 6 6" />
              </svg>
              <input
                className="auth-input"
                type="search"
                aria-label={t("filter")}
                placeholder={t("filter")}
                value={filters.search}
                maxLength={100}
                onChange={e => filter({ search: e.target.value })}
              />
            </label>
            <select
              className="auth-input"
              aria-label={t("sort")}
              value={filters.order}
              onChange={e => filter({ order: e.target.value })}
            >
              {(["recent", "oldest", "name", "copies"] as const).map(key => (
                <option key={key} value={key}>
                  {t(key)}
                </option>
              ))}
            </select>
          </div>
          <div className="yk-altar-pair">
            <select
              className="auth-input"
              aria-label={t("category")}
              value={filters.category}
              onChange={e => filter({ category: e.target.value, license: "" })}
            >
              <option value="">{t("categories")}</option>
              {options?.categories.map(value => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
            <select
              className="auth-input"
              aria-label={t("license")}
              value={filters.license}
              onChange={e => filter({ license: e.target.value })}
            >
              <option value="">{t("licenses")}</option>
              {options?.licenses.map(value => (
                <option key={value} value={value}>
                  {formatLicenseName(value)}
                </option>
              ))}
            </select>
          </div>
          <div className="yk-altar-filter-options">
            <label>
              <input
                type="checkbox"
                checked={filters.duplicates}
                onChange={e => filter({ duplicates: e.target.checked })}
              />
              {t("duplicates")}
            </label>
            <button
              type="button"
              disabled={!dirty}
              onClick={() => filter(defaultFilters)}
            >
              {t("clear")}
            </button>
          </div>
          {filters.duplicates && (
            <p className={conflict ? "yk-altar-last" : undefined}>
              {conflict ?? t("keepOne")}
            </p>
          )}
        </div>
        <details>
          <summary>{t("rules")}</summary>
          <p>{t("protected")}</p>
        </details>
        <InventoryPage
          key={JSON.stringify([tier, filters, revision])}
          tier={tier}
          filters={filters}
          onOptions={setOptions}
          page={page}
          selected={selected}
          onApply={applySelection}
          onPage={next => updateDraft({ page: next })}
        />
      </section>
      {historyOpen && <History onClose={() => setHistoryOpen(false)} />}
      <Modal
        open={confirm}
        onClose={close}
        className={
          prize && phase === "cinematic"
            ? "yk-invocation yk-lr-file-modal"
            : "yk-altar-modal"
        }
        title={t(
          !prize ? "confirm" : phase === "summary" ? "received" : "waiting"
        )}
      >
        {prize && phase === "deal" ? (
          <CardFan selected={selected} dealing />
        ) : prize && phase === "cinematic" ? (
          <CardCinematic
            key={prize.instanceId}
            card={prize}
            autoAdvance={false}
            onRevealStart={() => play(prize.rarity === "LR" ? "lr" : "ssr")}
            onReplay={() => play(intro)}
            onContinue={showSummary}
          />
        ) : prize ? (
          <div className="yk-altar-result" data-tier={tier}>
            <div className="yk-altar-prize">
              <Artwork card={prize} />
            </div>
            <div className="yk-altar-reward">
              <RewardBadge prize={prize} />
              <p role="status">{t("reward", { name: prize.name })}</p>
              <Button onClick={close}>
                {t(closed ? "closeResult" : "again")}
              </Button>
            </div>
          </div>
        ) : (
          <>
            <div className="yk-altar-review">
              {selected.map(card => (
                <div key={card.instanceId}>
                  <Artwork card={card} />
                  <strong>{card.name}</strong>
                  <ObtainedAt card={card} />
                </div>
              ))}
            </div>
            <p>{t("warning", { rarity: tier })}</p>
            <p>{t("noRepeat")}</p>
            <Warnings cards={selected} />
            {lastCopies.map(c => (
              <p className="yk-altar-last" key={c.id}>
                {t("last", { name: c.name })}
              </p>
            ))}
            <div className="yk-altar-confirm">
              <Button disabled={pending} variant="secondary" onClick={close}>
                {t("cancel")}
              </Button>
              <Button
                disabled={pending}
                aria-busy={pending}
                variant="danger"
                onClick={() => void confirmDeal()}
              >
                {t(pending ? "waiting" : "start")}
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

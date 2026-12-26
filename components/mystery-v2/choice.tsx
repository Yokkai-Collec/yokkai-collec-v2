"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { YokaiCard } from "@/components/yokai-card";
import { SpecialFrame } from "@/components/mystery-edition";
import {
  chooseMysteryCard,
  getPendingMysteryChoices,
  type MysteryRound,
  type PendingMysteryChoice
} from "@/lib/data/mystery-v2";
import { packCountdown } from "@/lib/ui/pack-countdown";
import { specialThreshold } from "@/lib/ui/mystery-v2-rules";
import { Dialog } from "./ui";
import { Icon } from "./art";
import "@/styles/mystery-v2.css";

type Options = PendingMysteryChoice["options"];
export function Deadline({
  deadline,
  clockOffset = 0,
  mine
}: {
  deadline: string;
  clockOffset?: number;
  mine: boolean;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const [localNow, setNow] = useState(() => Date.now());
  const now = localNow + clockOffset;
  const end = Date.parse(deadline);
  const expired = now >= end;
  useEffect(() => {
    if (expired) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [expired]);
  return (
    <div className="mv-deadline">
      <div>
        <Icon name="clock" size={16} />
        {t("choiceTime")}{" "}
        <strong role="timer">{packCountdown(end, now, true)}</strong>
      </div>
      <p>
        {expired ? t("assigning") : t(mine ? "choiceExpiry" : "publicExpiry")}
      </p>
      <time dateTime={deadline}>
        {fmt.dateTime(end, {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
        })}
      </time>
    </div>
  );
}

export function ChoiceCards({
  id,
  options,
  mine,
  deadline,
  clockOffset = 0,
  chosen,
  special,
  onResolved
}: {
  id: string;
  options: Options;
  mine: boolean;
  deadline: string;
  clockOffset?: number;
  chosen: MysteryRound["chosen"];
  special: boolean;
  onResolved?: (selected: 0 | 1) => Promise<void>;
}) {
  const t = useTranslations("mysteryV2");
  const [confirm, setConfirm] = useState<0 | 1>();
  const [receipt, setReceipt] = useState<0 | 1>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const locked = useRef(false);
  const localDeadline = Date.parse(deadline) - clockOffset;
  const [now, setNow] = useState(() => Date.now());
  const expired = now >= localDeadline;
  useEffect(() => {
    if (expired || chosen != null || !mine) return;
    const timer = setTimeout(
      () => setNow(Math.max(localDeadline, Date.now())),
      Math.max(0, localDeadline - Date.now())
    );
    return () => clearTimeout(timer);
  }, [chosen, localDeadline, expired, mine]);
  const kept = chosen ?? receipt;
  async function claim(index: 0 | 1) {
    if (locked.current || kept != null) return;
    locked.current = true;
    setBusy(true);
    setFailed(false);
    try {
      // A concurrent tab or the expiry worker may already have selected the other option.
      const result = await chooseMysteryCard(id, index);
      setReceipt(result);
      setConfirm(undefined);
      await onResolved?.(result).catch(() => undefined);
    } catch {
      setFailed(true);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  return (
    <div
      className="mv-picks"
      role="group"
      aria-label={t(special ? "specialGoal" : "goal75")}
    >
      {options.map((card, i) => (
        <div
          className="mv-pick"
          key={card.id}
          data-choice={kept == null ? "open" : kept === i ? "kept" : "passed"}
        >
          <div className="mv-pick-face">
            <YokaiCard {...card} imageLoading="eager" />
            {special && (kept == null || kept === i) && <SpecialFrame />}
          </div>
          {kept == null && mine && !expired && (
            <button
              className="mv-primary"
              disabled={busy}
              onClick={() => {
                setFailed(false);
                setConfirm(i === 0 ? 0 : 1);
              }}
              aria-label={t("keepCard", { name: card.name })}
            >
              <Icon name="check" size={16} />
              {t("keep")}
            </button>
          )}
          {kept === i && (
            <span className="mv-picked" role="img" aria-label={t("retained")}>
              <Icon name="check" />
            </span>
          )}
        </div>
      ))}
      {confirm != null && kept == null && !expired && (
        <Dialog
          title={t("keepCard", { name: options[confirm].name })}
          close={() => {
            if (!busy) setConfirm(undefined);
          }}
        >
          <p>{t("finalChoice")}</p>
          {failed && <p role="alert">{t("choiceError")}</p>}
          <button
            className="mv-primary"
            disabled={busy}
            onClick={() => void claim(confirm)}
          >
            {t("confirm")}
          </button>
        </Dialog>
      )}
    </div>
  );
}

export function PendingChoices({
  exclude,
  revision,
  onAward
}: {
  exclude?: string;
  revision?: string;
  onAward?: () => void;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const [items, setItems] = useState<PendingMysteryChoice[]>([]);
  const [selected, select] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [retry, reload] = useState(0);
  const [awarded, setAwarded] = useState<string>();
  useEffect(() => {
    let active = true,
      reading = false;
    async function refresh() {
      if (document.hidden || reading) return;
      reading = true;
      try {
        const data = await getPendingMysteryChoices();
        if (active) {
          setItems(data);
          setFailed(false);
        }
      } catch (error) {
        if (active) setFailed((error as { code?: string }).code !== "PGRST202");
      } finally {
        reading = false;
      }
    }
    void refresh();
    const interval = setInterval(refresh, 30000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [revision, retry]);
  const others = items.filter(item => item.id !== exclude);
  const selectedItem = others.find(item => item.id === selected);
  if (!others.length && !failed && !awarded) return null;
  return (
    <div className="mv-root mv-queue">
      {awarded && (
        <div role="status" className="mv-notice mv-box">
          <Icon name="check" />
          <b>
            {t("retained")} · {awarded}
          </b>
          <Link href="/collection">{t("viewCopy")}</Link>
          <button
            className="mv-icon"
            aria-label={t("close")}
            onClick={() => setAwarded(undefined)}
          >
            <Icon name="close" />
          </button>
        </div>
      )}
      {failed && (
        <button className="mv-outline" onClick={() => reload(v => v + 1)}>
          {t("retryChoices")}
        </button>
      )}
      {others.map(item => (
        <button
          key={item.id}
          className="mv-notice mv-box"
          onClick={() => select(item.id)}
        >
          <Icon name="gift" />
          <b>
            {t("myVictory", { amount: fmt.number(item.amount) })} · {t("claim")}
          </b>
          <time dateTime={item.deadline}>
            {t("until", {
              date: fmt.dateTime(new Date(item.deadline), {
                dateStyle: "short",
                timeStyle: "short",
                timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
              })
            })}
          </time>
          <Icon name="right" />
        </button>
      ))}
      {selectedItem && (
        <Dialog title={t("chooseOne")} close={() => select(undefined)}>
          <ChoiceCards
            key={selectedItem.id}
            {...selectedItem}
            special={selectedItem.participants >= specialThreshold}
            mine
            chosen={null}
            onResolved={async index => {
              setAwarded(selectedItem.options[index].name);
              onAward?.();
              select(undefined);
              setItems(list => list.filter(i => i.id !== selectedItem.id));
              reload(v => v + 1);
            }}
          />
          <Deadline
            deadline={selectedItem.deadline}
            clockOffset={selectedItem.clockOffset}
            mine
          />
        </Dialog>
      )}
    </div>
  );
}

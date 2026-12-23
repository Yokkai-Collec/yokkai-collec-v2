"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/utils/supabase/client";
import { RewardPack, type DayGift } from "@/components/login-legacy";
import { LAST_DAY as maxDay } from "@/components/login-track";

const button =
  "rounded-xl border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-semibold hover:bg-slate-700 disabled:opacity-40";
const input =
  "rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-base text-white min-w-0 w-full";
const fields = ["karas", "regular", "packs"] as const;

export function GiftEditor() {
  const t = useTranslations("dailyLogin"),
    names = useTranslations("playerTitles.names");
  const [day, setDay] = useState(1);
  const [gift, setGift] = useState<DayGift>();

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<
    "saved" | "saveError" | "empty" | "error"
  >();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    void createClient()
      .from("login_day_gifts")
      .select("*")
      .eq("day", day)
      .abortSignal(ctrl.signal)
      .maybeSingle()
      .then(({ data, error }) => {
        if (ctrl.signal.aborted) return;
        if (error || !data) {
          setFeedback("error");
          return;
        }
        setGift(data);
      });
    return () => ctrl.abort();
  }, [day, retry]);
  function choose(value: number) {
    if (
      busy ||
      value === day ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > maxDay
    )
      return;
    setFeedback(undefined);
    setGift(undefined);
    setDay(value);
  }
  async function save(form: FormData) {
    if (busy || !gift || day !== gift.day) return;
    const values = {
      karas: Number(form.get("karas")),
      regular: Number(form.get("regular")),
      packs: Number(form.get("packs"))
    };
    if (
      !gift.items.length &&
      !gift.title &&
      !values.karas &&
      !values.regular &&
      !values.packs
    ) {
      setFeedback("empty");
      return;
    }
    setBusy(true);
    setFeedback(undefined);
    try {
      const table = createClient().from("login_day_gifts");
      const query = table
        .update(values)
        .eq("day", day)
        .eq("karas", gift.karas)
        .eq("packs", gift.packs)
        .eq("regular", gift.regular);
      const { data, error } = await query.select().single();
      if (error || !data) {
        setFeedback("saveError");
        return;
      }

      setGift(data);
      setFeedback("saved");
    } catch {
      setFeedback("saveError");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="grid gap-5 md:grid-cols-[270px_1fr]">
      <div className="min-w-0 space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5">
        <form
          key={day}
          onSubmit={e => {
            e.preventDefault();
            choose(Number(new FormData(e.currentTarget).get("day")));
          }}
        >
          <label className="font-semibold" htmlFor="gift-day">
            {t("chooseGift")}
          </label>
          <div className="mt-3 flex gap-2">
            <input
              className={input}
              id="gift-day"
              type="number"
              min={1}
              max={maxDay}
              required
              name="day"
              defaultValue={day}
            />
            <button className={button} disabled={busy}>
              {t("browse")}
            </button>
          </div>
        </form>
        <div className="flex overflow-x-auto gap-2 pb-1 md:grid md:grid-cols-3">
          {[
            1, 7, 14, 28, 30, 60, 90, 120, 150, 180, 210, 240, 250, 270, 300,
            330, 360, 365
          ].map(n => (
            <button
              type="button"
              key={n}
              aria-label={t("changeDay", { day: n })}
              aria-pressed={day === n}
              className={
                button +
                " aria-pressed:border-sky-300 aria-pressed:text-sky-200"
              }
              disabled={busy}
              onClick={() => choose(n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0 rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-900 to-blue-950 p-5 sm:p-7">
        <div className="flex items-center justify-between gap-2">
          <button
            className={button}
            type="button"
            aria-label={t("prevAdmin")}
            disabled={busy || day === 1}
            onClick={() => choose(day - 1)}
          >
            ‹
          </button>
          <h2 className="text-xl font-bold text-sky-100">
            {t("day", { n: day })}
          </h2>
          <button
            className={button}
            type="button"
            aria-label={t("nextAdmin")}
            disabled={busy || day === maxDay}
            onClick={() => choose(day + 1)}
          >
            ›
          </button>
        </div>
        {gift?.day === day ? (
          <form
            key={day}
            className="mt-5 space-y-4"
            onSubmit={e => {
              e.preventDefault();
              void save(new FormData(e.currentTarget));
            }}
            onChange={() => setFeedback(undefined)}
          >
            {fields.map((field, i) => (
              <label
                key={field}
                className="grid grid-cols-[32px_1fr_minmax(75px,26%)] items-center gap-2 text-sm font-semibold sm:text-base"
              >
                <span className="text-center text-2xl text-amber-300 [&_img]:h-10 [&_img]:w-auto">
                  {i === 0 ? "◆" : <RewardPack regular={i === 1} />}
                </span>
                {["Karas", "Regular Packs", "Decision Packs"][i]}
                <input
                  type="number"
                  min={0}
                  max={i === 0 ? 100000 : 100}
                  step={1}
                  required
                  name={field}
                  className={input}
                  defaultValue={gift[field]}
                  disabled={busy}
                />
              </label>
            ))}
            {!!gift.items.length && (
              <p className="text-sm text-amber-100">
                <strong>{t("adminFixed")}</strong> ·{" "}
                {gift.items.map(id => t(id)).join(" + ")}{" "}
                {gift.title &&
                  " · " + t("titleLabel", { name: names(gift.title) })}
              </p>
            )}
            <button
              disabled={busy}
              className="w-full rounded-xl bg-sky-300 px-4 py-3 font-bold text-slate-950 hover:bg-sky-200"
            >
              {t("save")}
            </button>
          </form>
        ) : (
          !feedback && <p className="mt-4">{t("loading")}</p>
        )}
        {feedback && (
          <p
            role="status"
            className={
              feedback === "saved"
                ? "mt-4 text-emerald-300"
                : "mt-4 text-rose-200"
            }
          >
            {feedback === "saved" ? t("saved", { day }) : t(feedback)}{" "}
            {feedback === "error" && (
              <button
                className={button}
                onClick={() => {
                  setFeedback(undefined);
                  setRetry(v => v + 1);
                }}
              >
                {t("retry")}
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}

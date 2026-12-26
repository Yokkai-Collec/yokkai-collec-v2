import { useFormatter, useTranslations } from "next-intl";
import { Icon } from "./art";
import { Gold } from "./ui";
import styles from "./auction-room.module.css";

type BidFormProps = {
  value: string;
  minimum: number;
  balance: number;
  committed: number;
  pending?: boolean;
  onChange: (value: string) => void;
  onSubmit: (total: number) => void;
  error?: string;
  outbid: boolean;
};

export function BidForm({
  value,
  minimum,
  balance,
  committed,
  pending = false,
  onChange,
  onSubmit,
  error,
  outbid
}: BidFormProps) {
  const t = useTranslations("mysteryV2");
  const profile = useTranslations("profileUi");
  const fmt = useFormatter();
  // The RPC takes an absolute bid. For the leader it only charges the increase.
  const total = Number(value);
  const maximum = balance + committed;
  const raising = committed > 0;
  const action = t(raising ? "raiseBid" : "bid");
  const invalid =
    !Number.isSafeInteger(total) || total < minimum
      ? t("under", { n: fmt.number(minimum) })
      : total > maximum
        ? t("over")
        : "";
  const disabled = pending || !!invalid;
  return (
    <form
      className="mv-bid"
      aria-busy={pending}
      onSubmit={event => {
        event.preventDefault();
        if (!disabled) onSubmit(total);
      }}
    >
      <div className={styles.bidLabel}>
        {raising ? (
          <strong className={styles.ahead}>
            <Icon name="check" size={16} />
            {t("ahead")}
          </strong>
        ) : (
          <strong>{t("yourBid")}</strong>
        )}
        <span>
          {t("balance")}
          <Gold amount={balance} />
          <span className="sr-only"> Karas</span>
        </span>
      </div>
      <div className={styles.bidEditor}>
        <div className="mv-entry">
          <button
            className="mv-icon"
            type="button"
            disabled={pending || total <= minimum}
            aria-label={t("decrease")}
            onClick={() => onChange(String(Math.max(minimum, total - 10)))}
          >
            <Icon name="minus" />
          </button>
          <label>
            <i className="yk-karas-gem" aria-hidden="true" />
            <input
              inputMode="numeric"
              autoComplete="off"
              disabled={pending}
              aria-label={t("yourBid")}
              aria-invalid={!!invalid}
              value={value}
              onFocus={event => event.target.select()}
              onChange={event => {
                const digits = event.target.value.replace(/\s/g, "");
                if (/^\d{0,10}$/.test(digits)) onChange(digits);
              }}
            />
          </label>
          <button
            className="mv-icon"
            type="button"
            disabled={pending || total + 10 > maximum}
            aria-label={t("increase", { n: 10 })}
            onClick={() => onChange(String(total + 10))}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className={styles.increments}>
          {[50, 100, 500].map(n => (
            <button
              type="button"
              key={n}
              disabled={pending || total + n > maximum}
              onClick={() => onChange(String(total + n))}
            >
              +{n}
            </button>
          ))}
        </div>
      </div>
      <button
        className={styles.bidAction}
        type="submit"
        disabled={disabled}
        aria-label={`${action} ${fmt.number(total)} Karas`}
      >
        <span>
          <Icon name="gavel" size={21} />
          {action}
        </span>
        <Gold amount={total} />
      </button>
      <p
        className={error || invalid ? "mv-error" : styles.bidHint}
        role="status"
      >
        {error ||
          invalid ||
          (raising
            ? t("raiseCost", { amount: total - committed })
            : outbid
              ? t("outbid")
              : profile("bidKarasNotice"))}
      </p>
    </form>
  );
}

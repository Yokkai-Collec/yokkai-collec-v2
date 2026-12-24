import { useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import { CommerceGate } from "@/components/commerce-access";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { gameErrorKey } from "@/i18n/game-messages";
import { Gold } from "./ui";
import { Icon } from "./art";

export function Bids({ auction }: { auction: AuctionPresentation }) {
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const fmt = useFormatter();
  return (
    <div className="mv-recent">
      <h3>{t("recent")}</h3>
      {!auction.history?.length && <p>{event("noBids")}</p>}
      <ol className="mv-feed">
        {auction.history?.map((b, i) => (
          <li key={b.id}>
            <div>
              <StyledPlayerAvatar
                size={28}
                name={b.name}
                image={b.avatarUrl ?? undefined}
              />
            </div>
            <b className="truncate">{b.mine ? t("you") : b.name}</b>
            {!i && <Icon name="crown" size={14} />}
            <span>
              {b.createdAt
                ? fmt.dateTime(new Date(b.createdAt), {
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
                  })
                : b.time}
            </span>
            <Gold amount={b.amount} />
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Offers({
  auction,
  onBid
}: {
  auction: AuctionPresentation;
  onBid?: (amount: number) => Promise<void>;
}) {
  const t = useTranslations("mysteryV2");
  const all = useTranslations();
  const fmt = useFormatter();
  const [typed, setTyped] = useState<string>();
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState("");
  const minimum = auction.nextBid;
  if (auction.bidSyncing)
    return <p role="status">{all("blackMarket.bidSyncing")}</p>;
  if (auction.status === "leading")
    return (
      <div className="mv-bid">
        <div className="mv-ahead">
          <Icon name="check" />
          {t("ahead")}
        </div>
      </div>
    );
  if (!onBid || minimum == null) return null;
  const balance = auction.balance ?? 0;
  // An edited amount is absolute. A live outbid must never increase it silently.
  const total = typed == null ? minimum : Number(typed);
  const invalid =
    total < minimum
      ? t("under", { n: fmt.number(minimum) })
      : total > balance
        ? t("over")
        : "";
  async function submit() {
    if (!onBid || invalid || locked.current) return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      await onBid(total);
      setTyped(undefined);
    } catch (e) {
      setError(all(gameErrorKey(e instanceof Error ? e.message : "")));
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  return (
    <CommerceGate>
      <form
        className="mv-bid"
        onSubmit={e => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="mv-entry">
          <button
            className="mv-icon"
            type="button"
            disabled={pending || total <= minimum}
            aria-label={t("decrease")}
            onClick={() => setTyped(String(Math.max(minimum, total - 10)))}
          >
            <Icon name="minus" />
          </button>
          <label>
            <i className="yk-karas-gem" />
            <input
              inputMode="numeric"
              autoComplete="off"
              disabled={pending}
              aria-label={t("yourBid")}
              value={typed ?? String(minimum)}
              onFocus={e => e.target.select()}
              onChange={e => {
                const val = e.target.value.replace(/\s/g, "");
                if (/^\d{0,10}$/.test(val)) {
                  setTyped(val);
                  setError("");
                }
              }}
            />
          </label>
          <button
            className="mv-icon"
            type="button"
            disabled={pending || total + 10 > balance}
            aria-label={t("increase", { n: 10 })}
            onClick={() => setTyped(String(total + 10))}
          >
            <Icon name="plus" />
          </button>
        </div>
        <div className="mv-quick">
          {[50, 100, 500].map(n => (
            <button
              type="button"
              key={n}
              disabled={pending || total + n > balance}
              onClick={() => setTyped(String(total + n))}
            >
              +{n}
            </button>
          ))}
        </div>
        <button className="mv-primary" disabled={pending || !!invalid}>
          <Icon name="gavel" size={20} />
          {t("bid")} · {fmt.number(total)} Karas
        </button>
        <p className="mv-error" role="status">
          {error ||
            invalid ||
            (auction.status === "outbid"
              ? t("outbid")
              : all("profileUi.bidKarasNotice"))}
        </p>
      </form>
    </CommerceGate>
  );
}

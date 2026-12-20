import Link from "next/link";
import { InfinitySymbol } from "@/components/infinity-symbol";
import { useTranslations, useFormatter } from "next-intl";
import type { CardDiscovery, CardOwner } from "@/lib/data/wishlist";

export function CardOwnerList({
  title,
  owners,
  reserve
}: {
  title: string;
  owners: CardOwner[];
  reserve?: CardDiscovery["blackMarketReserve"];
}) {
  const tv = useTranslations("catalogueUi");
  const format = useFormatter();
  function badges(owner: { firstLrCopy?: boolean; hasInfinity?: boolean }) {
    return (
      <>
        {owner.firstLrCopy && <strong className="yk-first-owner">LR #1</strong>}
        {owner.hasInfinity && (
          <span
            className="yk-owner-infinity"
            role="img"
            aria-label={tv("infinityOwner")}
            title={tv("infinityOwner")}
          >
            <InfinitySymbol />
          </span>
        )}
      </>
    );
  }
  function copies(count: number) {
    return (
      <span className="yk-catalogue-owner-copies">
        {format.number(count)} {tv("countPluralOneCopyOtherCopies", { count })}
      </span>
    );
  }
  return (
    <div className="yk-catalogue-owner-group">
      <h4>{title}</h4>
      {reserve || owners.length ? (
        <ul>
          {reserve && (
            <li className="yk-reserve-owner">
              <span>{tv("blackMarketReserve")}</span>
              <span className="yk-catalogue-owner-identity">
                {badges(reserve)}
                {copies(reserve.copies)}
              </span>
            </li>
          )}
          {owners.map((owner, index) =>
            owner.private ? (
              <li key={index}>
                <span className="yk-private-owner">
                  <span>{tv("privateOwner")}</span>
                  {owner.firstLrCopy && (
                    <strong className="yk-first-owner">LR #1</strong>
                  )}
                </span>
              </li>
            ) : (
              <li key={owner.id}>
                <Link href={`/profile/${owner.id}`} title={owner.pseudo}>
                  <span className="yk-catalogue-owner-identity">
                    <span className="yk-catalogue-owner-name">
                      {owner.pseudo}
                    </span>
                    {badges(owner)}
                  </span>
                  {copies(owner.copies)}
                </Link>
              </li>
            )
          )}
        </ul>
      ) : (
        <p>{tv("none")}</p>
      )}
    </div>
  );
}

import Link from "next/link";
import { useTranslations, useFormatter } from "next-intl";
import type { CardOwner } from "@/lib/data/wishlist";

export function CardOwnerList({
  title,
  owners
}: {
  title: string;
  owners: CardOwner[];
}) {
  const tv = useTranslations("catalogueUi");
  const format = useFormatter();
  return (
    <div className="yk-catalogue-owner-group">
      <h4>{title}</h4>
      {owners.length ? (
        <ul>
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
                  <span className="yk-catalogue-owner-name">
                    {owner.pseudo}
                  </span>
                  {owner.firstLrCopy && (
                    <strong className="yk-first-owner">LR #1</strong>
                  )}
                  <span className="yk-catalogue-owner-copies">
                    {format.number(owner.copies)}{" "}
                    {tv("countPluralOneCopyOtherCopies", {
                      count: owner.copies
                    })}
                  </span>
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

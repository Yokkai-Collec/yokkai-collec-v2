import { YokaiCard } from "@/components/yokai-card";
import type { Card } from "@/lib/data/cards";
import { cache } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { getFormatter, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { CommunityPage } from "@/components/community-page";
import { getVerifiedUser } from "@/lib/auth/session";
import { createClient } from "@/utils/supabase/server";

type Props = { params: Promise<{ id: string }> };

type Receipt = {
  card?: Card & { isEvolved?: boolean };
  name: string;
  rarity: string;
  amount: number;
  seller: string | null;
  buyer: string | null;
  soldAt: string;
};

const getReceipt = cache(async (id: string): Promise<Receipt | null> => {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) return null;
  if (!(await getVerifiedUser())) return null;

  const { data, error } = await createClient(await cookies()).rpc(
    "get_market_request_receipt",
    { p_sale_id: id }
  );
  // Support deploying the web app before the database migration.
  if (error?.code === "PGRST202") return null;
  if (error) throw error;
  return data;
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  if (await getReceipt(id)) {
    const t = await getTranslations("marketRequests");
    return { title: t("receiptTitle") };
  }
  const t = await getTranslations("market");
  return { title: t("auctionTitle") };
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const receipt = await getReceipt(id);
  if (!receipt) return <CommunityPage screen="auction" auctionId={id} />;

  const [t, profile, format] = await Promise.all([
    getTranslations("marketRequests"),
    getTranslations("profileUi"),
    getFormatter()
  ]);
  return (
    <CommunityPage screen="market">
      <section className="yk-sale-receipt">
        <Link href="/market/requests">
          <span aria-hidden="true">←</span> {t("receiptBack")}
        </Link>
        <h1>{t("receiptTitle")}</h1>
        <article>
          {receipt.card?.image && (
            <div className="yk-receipt-art">
              <YokaiCard
                {...receipt.card}
                animated={false}
                imageSizes="220px"
              />
            </div>
          )}
          <div className="yk-receipt-info">
            <span className="yk-receipt-success">
              <span aria-hidden="true">✓</span> {t("receiptStatus")}
            </span>
            <h2>{receipt.name}</h2>
            <p>
              {[receipt.rarity, receipt.card?.anime || receipt.card?.category]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <dl>
              <div>
                <dt>{t("receiptSeller")}</dt>
                <dd>{receipt.seller ?? profile("deletedPlayer")}</dd>
              </div>
              <div>
                <dt>{t("receiptBuyer")}</dt>
                <dd>{receipt.buyer ?? profile("deletedPlayer")}</dd>
              </div>
              <div>
                <dt>{t("receiptDate")}</dt>
                <dd>
                  <time dateTime={receipt.soldAt}>
                    {format.dateTime(new Date(receipt.soldAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                      timeZone: "Europe/Paris"
                    })}
                  </time>
                </dd>
              </div>
              <div className="yk-receipt-price">
                <dt>{t("price")}</dt>
                <dd>
                  <span aria-hidden="true" className="yk-karas-gem" />
                  {t("receiptAmount", { amount: receipt.amount })}
                </dd>
              </div>
            </dl>
          </div>
        </article>
      </section>
    </CommunityPage>
  );
}

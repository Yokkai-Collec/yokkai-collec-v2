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
      <section className="mx-auto w-full max-w-2xl space-y-5 px-4 py-6 break-words">
        <Link href="/market/requests" className="yk-button-secondary">
          {t("receiptBack")}
        </Link>
        <h1 className="yk-title">{t("receiptTitle")}</h1>
        <div className="space-y-4 rounded-panel border border-white/10 p-4 sm:p-6">
          <h2 className="text-xl font-semibold">{receipt.name}</h2>
          <p>{receipt.rarity}</p>
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-ink-3">{t("price")}</dt>
              <dd>{t("receiptAmount", { amount: receipt.amount })}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("receiptDate")}</dt>
              <dd>
                {format.dateTime(new Date(receipt.soldAt), {
                  dateStyle: "medium",
                  timeStyle: "short"
                })}
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("receiptSeller")}</dt>
              <dd>{receipt.seller ?? profile("deletedPlayer")}</dd>
            </div>
            <div>
              <dt className="text-ink-3">{t("receiptBuyer")}</dt>
              <dd>{receipt.buyer ?? profile("deletedPlayer")}</dd>
            </div>
          </dl>
        </div>
      </section>
    </CommunityPage>
  );
}

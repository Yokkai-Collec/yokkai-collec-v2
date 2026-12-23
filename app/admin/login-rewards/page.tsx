import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getAdminUser } from "@/lib/auth/admin";
import { createClient } from "@/utils/supabase/server";
import { Topbar } from "@/components/topbar";
import { AccountMenu } from "@/components/account-menu";
import { getCurrentKarasBalance, getCurrentPseudo } from "@/lib/auth/session";
import { AdminNavigation } from "../admin-navigation";
import { GiftEditor } from "./gift-editor";
import "./editor.css";

export default async function LoginRewardsPage() {
  const user = await getAdminUser();
  if (user.kind === "anonymous") redirect("/login?next=/admin/login-rewards");
  const client = createClient(await cookies());
  if (
    user.kind !== "admin" &&
    (await client.rpc("can_edit_login_gifts")).data !== true
  )
    notFound();
  const [t, karas, name] = await Promise.all([
    getTranslations("dailyLogin"),
    getCurrentKarasBalance(),
    user.kind === "admin" ? getCurrentPseudo(user.user.id) : undefined
  ]);
  return (
    <div className="min-h-dvh">
      <Topbar
        view="admin"
        account={<AccountMenu />}
        name={name ?? undefined}
        karas={karas}
      />
      <main
        data-login-editor=""
        className="mx-auto max-w-5xl px-4 pt-5 pb-64 sm:px-8 md:pb-32 space-y-4"
        id="main-content"
      >
        <h1 className="yk-title">{t("adminTitle")}</h1>
        {user.kind === "admin" && <AdminNavigation />}
        <p className="max-w-2xl text-sm leading-6 text-slate-300">
          {t("adminHelp")}
        </p>
        <GiftEditor />
      </main>
    </div>
  );
}

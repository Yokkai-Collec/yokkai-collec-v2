import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import ts from "typescript";
import { intlServer } from "./helpers/i18n.mjs";

const require = createRequire(import.meta.url);

function load(path, imports) {
  const source = readFileSync(path, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true
    }
  });
  const loadedModule = { exports: {} };
  vm.runInNewContext(outputText, {
    module: loadedModule,
    exports: loadedModule.exports,
    require: name =>
      name === "next-intl/server"
        ? intlServer
        : name === "@/components/locale-controls"
          ? { LocaleSelector: () => null }
          : Object.hasOwn(imports, name)
            ? imports[name]
            : name === "@/lib/ui/shop-release-announcement"
              ? shopReleaseAnnouncement
              : require(name),
    process: { env: {} }
  });
  return loadedModule.exports;
}

const shopReleaseAnnouncement = load("lib/ui/shop-release-announcement.ts", {});

test("the anonymous home page renders the same signup and shell with referral parameters intact", async () => {
  const AuthLayout = () => null;
  const SignUpPage = () => null;
  const home = load("app/page.tsx", {
    "@/components/maintenance-compensation": {
      MaintenanceCompensation: () => null
    },
    "@/lib/maintenance-compensation": {
      hasUnseenMaintenanceCompensation: async () => {
        throw new Error("Anonymous users must not query compensation");
      }
    },
    "@/lib/auth/session": { getVerifiedUser: async () => null },
    "@/components/home-dashboard": { HomeDashboard: () => null },
    "./(auth)/layout": { default: AuthLayout, __esModule: true },
    "./(auth)/signup/page": { default: SignUpPage, __esModule: true }
  });
  const searchParams = Promise.resolve({ ref: "0123456789ab" });
  const tree = await home.default({ searchParams });
  assert.equal(tree.type, AuthLayout);
  assert.equal(tree.props.children.type, SignUpPage);
  assert.equal(tree.props.children.props.searchParams, searchParams);
  const metadata = await home.generateMetadata();
  assert.equal(metadata.alternates.canonical, "/");
  assert.equal(metadata.openGraph.url, "/");
});

test("the connected home page renders the dashboard for the authenticated player", async () => {
  const HomeDashboard = () => null;
  const player = { id: "home-player", user_metadata: {} };
  const home = load("app/page.tsx", {
    "@/components/maintenance-compensation": {
      MaintenanceCompensation: () => null
    },
    "@/lib/maintenance-compensation": {
      hasUnseenMaintenanceCompensation: async id => {
        assert.equal(id, "home-player");
        return false;
      }
    },
    "@/lib/auth/session": {
      getVerifiedUser: async () => player
    },
    "@/components/home-dashboard": { HomeDashboard },
    "./(auth)/layout": { default: () => null, __esModule: true },
    "./(auth)/signup/page": { default: () => null, __esModule: true }
  });
  const tree = await home.default({ searchParams: Promise.resolve({}) });
  const dashboard = tree;
  assert.equal(dashboard.type, HomeDashboard);
  assert.equal(dashboard.props.userId, "home-player");
});

test("the shared layout offers the shop announcement once per signed-in player", async () => {
  const ShopReleaseNotice = () => null;
  const player = { id: "shop-player", user_metadata: {} };
  let session = null;
  let verifiedPlayer = null;
  const { ShopReleaseAnnouncementGate } = load(
    "components/shop-release-announcement-gate.tsx",
    {
      "@/components/shop-release-announcement": { ShopReleaseNotice },
      "@/lib/auth/session": {
        getCurrentUser: async () => session,
        getVerifiedUser: async () => verifiedPlayer
      }
    }
  );
  assert.equal(await ShopReleaseAnnouncementGate(), null);

  session = { id: player.id, user_metadata: {} };
  assert.equal(await ShopReleaseAnnouncementGate(), null);

  verifiedPlayer = player;
  const firstVisit = await ShopReleaseAnnouncementGate();
  assert.equal(firstVisit.type, ShopReleaseNotice);
  assert.equal(firstVisit.props.userId, "shop-player");
  assert.equal(firstVisit.props.enabled, true);
  player.user_metadata.yokkai_seen_mystery_auction_announcement =
    "2026-11-mystery-twice-daily-lr";
  player.user_metadata.yokkai_seen_packs_market_announcement =
    "2026-11-regular-pity-auction-limits";
  const afterOlderReceipt = await ShopReleaseAnnouncementGate();
  assert.equal(afterOlderReceipt.props.enabled, true);

  player.user_metadata[shopReleaseAnnouncement.SHOP_RELEASE_METADATA_KEY] =
    shopReleaseAnnouncement.SHOP_RELEASE_ID;
  const afterReceipt = await ShopReleaseAnnouncementGate();
  assert.equal(afterReceipt.props.enabled, false);
  session = player;
  verifiedPlayer = null;
  const withUpdatedSession = await ShopReleaseAnnouncementGate();
  assert.equal(withUpdatedSession.props.enabled, false);
});

test("the binder announcement is offered once per authenticated account", async () => {
  const constants = load("lib/ui/binder-release-announcement.ts", {});
  const BinderReleaseNotice = () => null;
  let session = null;
  let verifiedPlayer = null;
  const { BinderReleaseAnnouncementGate } = load(
    "components/binder-release-announcement-gate.tsx",
    {
      "@/components/binder-release-announcement": { BinderReleaseNotice },
      "@/lib/ui/binder-release-announcement": constants,
      "@/lib/auth/session": {
        getCurrentUser: async () => session,
        getVerifiedUser: async () => verifiedPlayer
      }
    }
  );
  assert.equal(await BinderReleaseAnnouncementGate(), null);
  session = { id: "binder-player", user_metadata: {} };
  assert.equal(await BinderReleaseAnnouncementGate(), null);
  verifiedPlayer = {
    ...session,
    user_metadata: {
      [shopReleaseAnnouncement.SHOP_RELEASE_METADATA_KEY]:
        shopReleaseAnnouncement.SHOP_RELEASE_ID
    }
  };
  const firstVisit = await BinderReleaseAnnouncementGate();
  assert.equal(firstVisit.type, BinderReleaseNotice);
  assert.equal(firstVisit.props.userId, "binder-player");
  assert.equal(firstVisit.props.enabled, true);
  // Reading the earlier binder management notice does not dismiss Prestige.
  verifiedPlayer.user_metadata[constants.BINDER_RELEASE_METADATA_KEY] =
    "2026-12-binder-management";
  assert.equal((await BinderReleaseAnnouncementGate()).props.enabled, true);
  verifiedPlayer.user_metadata[constants.BINDER_RELEASE_METADATA_KEY] =
    constants.BINDER_RELEASE_ID;
  assert.equal((await BinderReleaseAnnouncementGate()).props.enabled, false);
  session = verifiedPlayer;
  verifiedPlayer = null;
  assert.equal((await BinderReleaseAnnouncementGate()).props.enabled, false);
});

test("only the current release announcement is mounted globally", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  const dashboard = readFileSync("components/home-dashboard.tsx", "utf8");
  assert.match(layout, /<BinderReleaseAnnouncementGate\b/);
  assert.doesNotMatch(layout, /<ShopReleaseAnnouncementGate\b/);
  assert.match(layout, /"binderReleaseAnnouncement"/);
  assert.doesNotMatch(layout + dashboard, /<PacksMarketReleaseNotice\b/);
  assert.doesNotMatch(layout + dashboard, /<MysteryAuctionAnnouncement\b/);
});

test("acknowledging the binder release only updates the authenticated account once", async () => {
  const constants = load("lib/ui/binder-release-announcement.ts", {});
  let user = null;
  const updates = [];
  const { acknowledgeBinderRelease } = load(
    "app/binder-release-announcement/actions.ts",
    {
      "@/lib/ui/binder-release-announcement": constants,
      "next/headers": { cookies: async () => ({}) },
      "@/utils/supabase/server": {
        createClient: () => ({
          auth: {
            getUser: async () => ({ data: { user } }),
            updateUser: async update => {
              updates.push(update);
              Object.assign(user.user_metadata, update.data);
            }
          }
        })
      }
    }
  );
  await acknowledgeBinderRelease();
  assert.equal(updates.length, 0);
  user = { id: "signed-in-player", user_metadata: {} };
  await acknowledgeBinderRelease();
  assert.equal(updates.length, 1);
  assert.equal(
    updates[0].data[constants.BINDER_RELEASE_METADATA_KEY],
    constants.BINDER_RELEASE_ID
  );
  await acknowledgeBinderRelease();
  assert.equal(updates.length, 1);
});

test("the retired compensation popup is never queried or rendered, even for an eligible player", async () => {
  const HomeDashboard = () => null;
  const MaintenanceCompensation = () => null;
  const home = load("app/page.tsx", {
    "@/components/maintenance-compensation": { MaintenanceCompensation },
    "@/lib/maintenance-compensation": {
      hasUnseenMaintenanceCompensation: async id => {
        assert.fail("Retired compensation must not be queried on home");
      }
    },
    "@/lib/auth/session": {
      getVerifiedUser: async () => ({ id: "gift-player" })
    },
    "@/components/home-dashboard": { HomeDashboard },
    "./(auth)/layout": { default: () => null, __esModule: true },
    "./(auth)/signup/page": { default: () => null, __esModule: true }
  });
  const tree = await home.default({ searchParams: Promise.resolve({}) });
  assert.equal(tree.type, HomeDashboard);
  assert.equal(tree.props.userId, "gift-player");
});

function shell(getCurrentUser, redirect) {
  const SiteFooter = () => null;
  const { default: AuthLayout } = load("app/(auth)/layout.tsx", {
    "next/link": { default: () => null, __esModule: true },
    "next/image": { default: () => null, __esModule: true },
    "next/navigation": { redirect },
    "@/lib/auth/session": { getCurrentUser },
    "@/components/site-footer": { SiteFooter },
    "@/lib/discord-invite": {
      getDiscordInviteUrl: () => "https://discord.gg/dDVjCJyJs"
    },
    "@/styles/auth.css": {}
  });
  return { AuthLayout, SiteFooter };
}

test("a signed-in visitor goes directly to their packs instead of registration", async () => {
  const redirected = new Error("redirected");
  const { AuthLayout } = shell(
    async () => ({ id: "local-player" }),
    path => {
      assert.equal(path, "/boosters");
      throw redirected;
    }
  );
  await assert.rejects(
    AuthLayout({ children: "signup" }),
    error => error === redirected
  );
});

test("an anonymous visitor gets signup content and the shared Discord footer", async () => {
  const { AuthLayout, SiteFooter } = shell(
    async () => null,
    () => {
      assert.fail("An anonymous visitor must see registration, not a redirect");
    }
  );
  const tree = await AuthLayout({ children: "signup" });
  const children = tree.props.children;
  assert.equal(children[1].type, "main");
  assert.equal(children[1].props.children, "signup");
  assert.equal(children[2].type, SiteFooter);
  assert.equal(children[2].props.discordEnabled, true);
});

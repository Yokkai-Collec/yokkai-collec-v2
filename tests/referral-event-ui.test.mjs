import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { createTranslator } from "next-intl";
import { intl } from "./helpers/i18n.mjs";

const require = createRequire(import.meta.url);
const event = {
  id: "event",
  startsAt: "2026-11-14T19:00:00Z",
  endsAt: "2026-11-28T19:00:00Z",
  serverNow: "2026-11-15T19:00:00Z",
  validCount: 4,
  pending: ["Kitsune <secret>"],
  leaderboard: {
    entries: [
      { pseudo: "TopPlayer", position: 1, validCount: 6, mine: false },
      { pseudo: "MyPlayer", position: 2, validCount: 4, mine: true },
      { pseudo: "ThirdPlayer", position: 2, validCount: 4, mine: false },
      { pseudo: "FourthPlayer", position: 4, validCount: 1, mine: false }
    ],
    mine: { position: 2, validCount: 4, isPublic: true }
  },
  tiers: [
    { threshold: 3, karas: 750, awarded: true, badge: false },
    { threshold: 5, karas: 1600, awarded: false, badge: false },
    { threshold: 10, karas: 4000, awarded: false, badge: false },
    { threshold: 15, karas: 8000, awarded: false, badge: false },
    { threshold: 20, karas: 0, lrCards: 5, awarded: false, badge: true }
  ]
};
function load(file, state) {
  const exports = {};
  let index = 0;
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX
      }
    }).outputText,
    {
      exports,
      require: name => {
        if (name === "@/lib/ui/completion-title")
          return load("lib/ui/completion-title.ts");
        if (name === "@/lib/ui/license-name")
          return load("lib/ui/license-name.ts");
        if (name === "@/lib/ui/pro-loyalty")
          return load("lib/ui/pro-loyalty.ts");
        if (name === "next/dynamic")
          return {
            __esModule: true,
            default: () =>
              load("components/referral-event-leaderboard.tsx").default
          };
        if (name === "@/components/styled-player-avatar")
          return {
            StyledPlayerAvatar: ({ name }) =>
              React.createElement("span", { "aria-label": name })
          };
        if (name === "@/components/styled-player-name")
          return { StyledPlayerName: ({ name }) => name };
        if (name === "react")
          return {
            ...React,
            useState: initial => [state ? state[index++] : initial, () => {}],
            useEffect: () => {}
          };
        if (name === "next-intl") return intl;
        if (name === "@/components/event-banner")
          return load("components/event-banner.tsx");
        if (name === "@/components/event-scene")
          return load("components/event-scene.tsx");
        if (name === "@/components/card-shell")
          return {
            CardShell: ({ children }) =>
              React.createElement("div", null, children)
          };
        if (name === "next/link")
          return {
            __esModule: true,
            default: props => React.createElement("a", props)
          };
        if (name.endsWith(".css")) return {};
        if (name === "@/utils/supabase/client")
          return {
            createClient: () => {
              throw Error("SSR must not query or award anything");
            }
          };
        return require(name);
      }
    }
  );
  return exports;
}

test("event page exposes server progress, cumulative tiers, escaped pending pseudos and a countdown", () => {
  const { ReferralEventPanel, ReferralEventHubCard } = load(
    "components/referral-event.tsx"
  );
  const html = renderToStaticMarkup(
    React.createElement(ReferralEventPanel, { initialEvent: event })
  );
  assert.match(html, /4<\/strong>/);
  assert.match(html, /value="4" max="5"|max="5" value="4"/);
  assert.equal((html.match(/data-reached="true"/g) ?? []).length, 1);
  assert.equal((html.match(/data-reached="false"/g) ?? []).length, 4);
  assert.match(html, /Kitsune &lt;secret&gt;/);
  assert.match(html, /Recruiter/);
  assert.match(html, /Special Decision Pack/);
  assert.match(html, /Event leaderboard/);
  assert.match(html, /Your rank: #2/);
  assert.match(html, /data-mine="true"/);
  assert.match(html, /href="\/profile\/TopPlayer"/);
  assert.match(html, /<strong>6<\/strong><small>valid referrals<\/small>/);
  assert.equal((html.match(/data-slot="[123]"/g) ?? []).length, 3);
  assert.match(html, /class="yk-home-ranking-list" start="4"/);
  assert.match(html, /13d 0h 0m 0s/);
  assert.match(html, /1 more valid referral to unlock 1,600 Karas/);
  assert.match(readFileSync("app/layout.tsx", "utf8"), /"referralEvent"/);
  const card = renderToStaticMarkup(
    React.createElement(ReferralEventHubCard, {
      event,
      now: Date.parse(event.serverNow)
    })
  );
  assert.match(card, /href="\/referral-event"/);
  assert.match(card, /View Referral Event/);
  assert.match(card, /13d 00h 00m/);
});

test("promotion is visible only during the event, with an accessible destination", () => {
  for (const [now, visible] of [
    [event.startsAt, true],
    [event.endsAt, false],
    ["2026-11-13T19:00:00Z", false]
  ]) {
    const { ReferralEventPromotion } = load("components/referral-event.tsx", [
      event,
      Date.parse(now),
      false
    ]);
    const html = renderToStaticMarkup(
      React.createElement(ReferralEventPromotion)
    );
    assert.equal(html.includes('href="/referral-event"'), visible);
  }
});

test("referral pack advertises a single choice and shows the claimed LR afterward", () => {
  const { ReferralEventPanel } = load("components/referral-event.tsx");
  const rewardChoices = Array.from({ length: 5 }, (_, index) => ({
    id: `lr-${index}`,
    instanceId: `choice-${index}`,
    rarity: "LR"
  }));
  const render = rewards =>
    renderToStaticMarkup(
      React.createElement(ReferralEventPanel, {
        initialEvent: { ...event, ...rewards }
      })
    );
  assert.match(
    render({ rewardChoices }),
    /Reveal the 5 LR cards and choose which one/
  );
  assert.match(
    render({ rewardChoiceClaimed: true, rewardCards: [rewardChoices[0]] }),
    /View my LR/
  );
  assert.match(
    render({ rewardCards: rewardChoices }),
    /5 random LR cards are already in your collection/
  );
});

test("reference banners keep an exact compact countdown across the day boundary and expiry", () => {
  const { EventBannerCountdown } = load("components/event-banner.tsx");
  const now = Date.parse(event.serverNow);
  for (const [remaining, text] of [
    [13 * 86400, "13d 00h 00m"],
    [14 * 3600 + 5 * 60 + 32, "14h 05m 32s"],
    [-1, "00h 00m 00s"]
  ]) {
    const html = renderToStaticMarkup(
      React.createElement(EventBannerCountdown, {
        end: new Date(now + remaining * 1000).toISOString(),
        now
      })
    );
    assert.ok(html.includes(text), html);
    assert.match(html, /role="timer"/);
  }
});

test("milestone notifications share translated EN/FR content for push and inbox", () => {
  const { notificationItem } = load("lib/notification-item.ts");
  for (const locale of ["en", "fr"]) {
    const messages = JSON.parse(
      readFileSync(`messages/${locale}.json`, "utf8")
    );
    const item = notificationItem(
      {
        id: "n",
        type: "referral_event_tier",
        referenceId: "receipt",
        createdAt: event.serverNow,
        readAt: null,
        referralReward: 750
      },
      createTranslator({ locale, messages, namespace: "topbar" })
    );
    assert.equal(item.href, "/referral-event");
    assert.match(item.text, /750 Karas/);
    assert.equal(item.kind, "mission");
    const pack = notificationItem(
      {
        id: "pack",
        type: "referral_event_tier",
        referenceId: "receipt",
        createdAt: event.serverNow,
        readAt: null,
        referralReward: 0,
        referralPackCards: 5
      },
      createTranslator({ locale, messages, namespace: "topbar" })
    );
    assert.match(pack.text, /5 LR/);
    assert.match(pack.text, /Decision Pack/);
    assert.equal(pack.href, "/referral-event");
  }
});

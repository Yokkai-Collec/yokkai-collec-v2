import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";
import { englishMessages, intl } from "./helpers/i18n.mjs";

const messages = {
  ...englishMessages,
  mysteryV2: JSON.parse(readFileSync("messages/mystery-v2/en.json", "utf8"))
};
const translate = namespace =>
  createTranslator({ locale: "en", messages, namespace });
const t = translate("mysteryV2");

function load(file, imports) {
  const source = readFileSync(
    file.endsWith(".ts") ? file : "components/mystery-v2/" + file + ".tsx",
    "utf8"
  );
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX
      }
    }).outputText,
    {
      exports,
      require: name => {
        if (name.endsWith(".module.css")) return { default: {} };
        if (name === "react/jsx-runtime") return jsx;
        if (name === "react") return React;
        if (name === "next-intl")
          return { ...intl, useTranslations: translate };
        if (name === "./art")
          return { Icon: ({ name }) => "[" + name + "]", Orbit: () => null };
        if (name === "./ui") return { Gold: ({ amount }) => String(amount) };
        if (name === "@/components/auction-player-link")
          return { AuctionPlayerLink: ({ children }) => children };
        if (name === "@/components/loyalty")
          return { MemberStar: ({ age }) => "PRO" + age };
        if (!(name in imports)) throw Error("Unexpected import " + name);
        return imports[name];
      }
    }
  );
  return exports;
}

const { AuctionPanels } = load("auction-panels", {
  "next/image": { default: ({ src }) => src },
  "./bid-motion": load("bid-motion", {}),
  "./discussion": load("discussion", {
    "@/components/auction-chat-panel": {
      AuctionChatPanel: ({ auctionId, finished, readOnlyMessage }) =>
        [auctionId, finished ? "closed" : readOnlyMessage || "live"].join("/")
    }
  })
});

const { BidForm } = load("bid-form", {});
const { Offers } = load("bids", {
  "./bid-form": { BidForm },
  "@/components/commerce-access": { CommerceGate: ({ children }) => children },
  "@/i18n/game-messages": {}
});

test("The leader can raise by 10 when only 10 uncommitted Karas remain", () => {
  const auction = {
    status: "leading",
    amount: 1250,
    nextBid: 1260,
    balance: 10
  };
  const html = renderToStaticMarkup(
    React.createElement(Offers, { auction, onBid: async () => {} })
  );
  assert.ok(html.includes(t("ahead")));
  assert.match(html, /type="submit" aria-label="Raise to 1,260 Karas"/);
  assert.match(html, /extra 10 Karas/);
  assert.doesNotMatch(html, /Insufficient balance/);
});

const rules = load("lib/ui/mystery-v2-rules.ts", {});
const { AuctionStage } = load("stage", {
  "@/lib/ui/mystery-v2-rules": rules,
  "@/components/event-scene": { MysteryCardBack: () => null },
  "./stage-effects": { StageEffects: () => null },
  "./second-wind": {},
  "./bid-motion": load("bid-motion", {}),
  "./finale": load("finale", { "@/lib/ui/mystery-v2-rules": rules })
});

test("The stage alone shows the auction clock through sudden death, with a separate entry cutoff", () => {
  function stage(seconds, sudden = false) {
    const round = { edition: "classic", count: 29 };
    return renderToStaticMarkup(
      React.createElement(AuctionStage, {
        ...round,
        rates: rules.odds(round),
        clock:
          seconds == null
            ? undefined
            : { seconds, text: rules.time(seconds), sudden, now: 0 },
        phase: rules.finalePhase(seconds ?? 0, sudden),
        joined: true
      })
    );
  }
  assert.match(stage(3601), /01:00:01/);
  const warning = stage(420);
  assert.match(warning, /00:07:00/);
  assert.match(warning, /02:00/);
  assert.match(stage(100), /00:01:40/);
  const overtime = stage(54, true);
  assert.match(overtime, /00:00:54/);
  assert.equal(overtime.match(/role="timer"/g)?.length, 1);
  assert.doesNotMatch(stage(0), /role="timer"/);
  assert.doesNotMatch(stage(undefined), /role="timer"/);
});

test("The bid action shows the selected amount and stays disabled for pending or invalid offers", () => {
  const form = props =>
    renderToStaticMarkup(
      React.createElement(BidForm, {
        value: "1260",
        minimum: 1260,
        balance: 1500,
        committed: 0,
        outbid: false,
        ...props
      })
    );
  const html = form({});
  assert.match(html, /type="submit" aria-label="Place bid 1,260 Karas"/);
  assert.match(html, /disabled="">\+500/);
  assert.match(form({ pending: true }), /type="submit" disabled/);
  assert.match(form({ balance: 1259 }), /type="submit" disabled/);
  const leading = form({ committed: 1250, balance: 10 });
  assert.match(leading, /type="submit" aria-label="Raise to 1,260 Karas"/);
  assert.match(leading, /extra 10 Karas/);
  assert.match(leading, /disabled="">\+50/);
  assert.match(form({ committed: 1250, balance: 9 }), /type="submit" disabled/);
  assert.match(
    form({ committed: 1250, balance: 10, value: "1259" }),
    /type="submit" disabled/
  );
});

const history = ["Akira", "Moka", "Kaizen", "Nox"].map((name, i) => ({
  id: name,
  name,
  amount: 100 - 10 * i,
  time: "15:31",
  avatarUrl: "/" + name + ".jpg",
  proMonths: i + 1
}));
function render(overrides) {
  return renderToStaticMarkup(
    React.createElement(AuctionPanels, {
      auctionId: "test-round",
      amount: 100,
      winner: "Akira",
      bidCount: history.length,
      history,
      clock: { seconds: 50, text: "00:00:50", sudden: true, now: 0 },
      liveLabel: "Live",
      spectator: false,
      ...overrides
    })
  );
}

test("Mystery room shows the three latest offers, their PRO badges and the real auction chat", () => {
  const html = render({ spectator: true });
  assert.ok(html.includes(t("seeAll")));
  assert.ok(html.includes(t("expandChat")));
  assert.match(html, /PRO1.*PRO2.*PRO3/);
  assert.doesNotMatch(html, /Nox/);
  assert.ok(html.includes("test-round/" + t("finale.chat")));
  assert.match(
    render({ clock: undefined, status: "won" }),
    /test-round\/closed/
  );
});

test("The best offer keeps its bidder and price without duplicating the stage countdown", () => {
  const panel = render({}).split("mv-recent")[0];
  assert.match(panel, /Akira/);
  assert.match(panel, /100/);
  assert.doesNotMatch(panel, /role="timer"|00:00:50/);
});

test("An optimistic offer never borrows the previous leader's avatar or badge", () => {
  const html = render({ amount: 110, status: "leading", winner: undefined });
  const summary = html.split("mv-recent")[0];
  assert.ok(summary.includes(t("you")));
  assert.match(summary, /110/);
  assert.doesNotMatch(summary, /Akira|PRO1/);
  assert.doesNotMatch(html, /\[crown\]/);
});

test("An optimistic raise keeps the same leader's identity while history refreshes", () => {
  const html = render({
    amount: 110,
    status: "leading",
    winner: undefined,
    history: [{ ...history[0], mine: true }]
  });
  const summary = html.split("mv-recent")[0];
  assert.ok(summary.includes(t("you")));
  assert.match(summary, /Akira.jpg.*PRO1.*110/);
});

test("A disqualified leader leaves an offer history but no replacement winner", () => {
  const html = render({ amount: 50, status: "outbid", winner: undefined });
  const summary = html.split("mv-recent")[0];
  assert.ok(summary.includes(translate("mysteryAuction")("noBids")));
  assert.doesNotMatch(summary, /Akira/);
  assert.match(html, /Akira/);
  assert.doesNotMatch(html, /\[crown\]/);
});

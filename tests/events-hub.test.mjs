import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { createTranslator } from "next-intl";

function transpileComponent(path) {
  return ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX
    }
  }).outputText;
}

test("only live Black Market listings accelerate when any lot enters its final three minutes", () => {
  const exports = {};
  vm.runInNewContext(transpileComponent("components/black-market.tsx"), {
    exports,
    require: name => (name === "next/dynamic" ? { default: () => null } : {})
  });
  const delay = (remaining, listings = true) =>
    exports.blackMarketRefreshDelay(
      {
        endsAt: new Date(900_000).toISOString(),
        auctions: [900_000, remaining].map(ms => ({
          endsAt: new Date(ms).toISOString()
        }))
      },
      0,
      listings
    );
  assert.equal(delay(210_000), 15_000);
  assert.equal(delay(182_000), 2000);
  assert.equal(delay(180_000), 3000);
  assert.equal(delay(120_000, false), 15_000);
  assert.equal(delay(500), 700);
  assert.equal(delay(-1000), 15_000);
  assert.equal(
    exports.blackMarketRefreshDelay(
      { startsAt: new Date(1500).toISOString(), auctions: [] },
      0,
      true
    ),
    1700
  );
});

test("the events hub lists the real event, filters its status, and keeps results separate from the next edition", () => {
  const source = transpileComponent("components/events-hub.tsx");
  const blackMarketSource = transpileComponent("components/black-market.tsx");
  const christmasSource = transpileComponent("components/christmas-promo.tsx");
  const season = {};
  vm.runInNewContext(transpileComponent("lib/data/christmas-season.ts"), {
    exports: season,
    process: {
      env: { NODE_ENV: "production", NEXT_PUBLIC_CHRISTMAS_PREVIEW: "true" }
    }
  });
  for (const locale of ["en", "fr"]) {
    const messages = JSON.parse(
      readFileSync(`messages/${locale}.json`, "utf8")
    );
    let filter = "all";
    let state = { failed: false };
    let referral = { event: null, now: 1 };
    let blackMarket = { event: undefined, now: 1 };
    let sunset = { event: null, now: 1 };
    let blackout = { event: null, now: 1 };
    const exports = {};
    const blackMarketExports = {};
    const christmasExports = {};
    let christmasEnabled = false;
    const dependencies = {
      require: name => {
        if (name === "react/jsx-runtime") return jsx;
        if (name === "react") return { useState: () => [filter, () => {}] };
        if (name === "next-intl")
          return {
            useTranslations: namespace =>
              createTranslator({ locale, messages, namespace })
          };
        if (name === "next/link") return { default: "a" };
        if (name === "next/image") return { default: () => null };
        if (name === "next/dynamic")
          return {
            default:
              () =>
              ({ viewerId, auctionId }) =>
                viewerId ? `launch-${viewerId}-${auctionId ?? "waiting"}` : null
          };
        if (name === "@/utils/supabase/client") return {};
        if (name.endsWith("/event-banner"))
          return {
            EventBannerFrame: ({ href, label, children }) =>
              jsx.jsx(href ? "a" : "div", {
                href,
                "aria-label": label,
                children
              }),
            EventBannerArt: ({ children, secondary }) =>
              secondary
                ? [children, secondary]
                : (children ?? jsx.jsx("div", { "data-event-art": true })),
            EventBannerCountdown: () =>
              jsx.jsx("span", { children: "01:00:00" }),
            EventBannerClockIcon: () => null,
            EventBannerArrow: () => null,
            EventsEmptyArt: () => null
          };
        if (name.endsWith("/event-scene"))
          return { EventCardShowcase: ({ children }) => children };
        if (name.endsWith("/black-market"))
          return {
            ...blackMarketExports,
            useBlackMarketEvent: () => blackMarket
          };
        if (name.endsWith("/christmas-promo")) return christmasExports;
        if (name.endsWith("/booster-opening-document")) return {};
        if (name.endsWith("/christmas-season"))
          return {
            ...season,
            get christmasEnabled() {
              return christmasEnabled;
            }
          };
        if (name.endsWith("/christmas-event"))
          return {
            useChristmasEvent: () => ({ event: null }),
            useChristmasRoster: () => [
              { id: "christmas-asta", name: "Asta (Christmas)", rarity: "LR" }
            ]
          };
        if (name.endsWith("/referral-event"))
          return {
            useReferralEvent: () => referral,
            ReferralEventHubCard: () =>
              jsx.jsx("li", {
                className: "yk-event-card",
                children: jsx.jsx("a", {
                  href: "/referral-event",
                  children: "Referral Event"
                })
              })
          };
        if (name === "@/lib/data/blackout-preview")
          return { blackoutPreviewEnabled: false };
        if (name.endsWith("/gta-sunset-event"))
          return {
            useGtaSunsetEvent: (_enabled, edition) =>
              edition === "blackout" ? blackout : sunset,
            GtaSunsetHubCard: ({ edition }) =>
              jsx.jsx("li", {
                className: "yk-event-card",
                children: jsx.jsx("a", {
                  href:
                    edition === "blackout"
                      ? "/events/black-friday"
                      : "/boosters#gta-sunset",
                  children:
                    edition === "blackout"
                      ? messages.blackout.title
                      : messages.gtaSunset.title
                })
              })
          };
        if (name.endsWith("/mystery-auction"))
          return {
            useMysteryAuctionEvent: () => state,
            MysteryCardBack: () => jsx.jsx("div", { "data-mystery-back": true })
          };
        if (name.endsWith("/yokai-card"))
          return {
            YokaiCard: card =>
              jsx.jsx("img", {
                alt: card.name,
                src: card.image,
                "data-rarity": card.rarity
              })
          };
        if (name.endsWith("/ui"))
          return {
            Karas: ({ amount }) => jsx.jsx("span", { children: amount })
          };
        if (name.endsWith("/deal-session"))
          return { clearDealSession: () => {} };
        if (name.endsWith("/pack-countdown"))
          return { packCountdown: () => "01:00:00" };
        if (name.endsWith(".css")) return {};
        throw Error(name);
      }
    };
    vm.runInNewContext(blackMarketSource, {
      ...dependencies,
      exports: blackMarketExports
    });
    vm.runInNewContext(christmasSource, {
      ...dependencies,
      exports: christmasExports
    });
    vm.runInNewContext(source, { ...dependencies, exports });
    const render = () => renderToStaticMarkup(jsx.jsx(exports.EventsHub, {}));
    const home = () =>
      renderToStaticMarkup(jsx.jsx(exports.EventsHub, { home: true }));
    assert.equal(home(), ""); // Home promotes live events only.
    assert.match(render(), /yk-event-card/); // Known event remains discoverable before its migration is deployed.
    assert.doesNotMatch(render(), /<img/);
    const auction = {
      id: "auction",
      status: "active",
      amount: 70,
      endsAt: "2099-01-07T20:00:00Z",
      card: null,
      winner: "Player",
      history: []
    };
    state = {
      event: { auction, nextStartsAt: "2099-01-14T19:00:00Z" },
      now: 1,
      failed: false
    };
    filter = "live";
    const launch = home =>
      renderToStaticMarkup(
        jsx.jsx(exports.EventsHub, { home, viewerId: "alice" })
      );
    for (const home of [true, false]) {
      assert.doesNotMatch(launch(home), /launch-alice/);
      state.event.daily = true;
      assert.doesNotMatch(launch(home), /launch-alice/); // V1 still open during rollout.
      state.event.auction = {
        ...auction,
        mysteryV2: { edition: "classic", participants: 30 }
      };
      assert.match(launch(home), /launch-alice-auction/);
      state.failed = true;
      assert.doesNotMatch(launch(home), /launch-alice/);
      state.failed = false;
      state.event.auction = null;
      assert.match(launch(home), /launch-alice-waiting/);
      state.event.auction = auction;
      state.event.daily = false;
    }
    assert.match(render(), /href="\/market\/auction"/);
    assert.match(render(), /Player/);
    assert.match(home(), /href="\/market\/auction"/);
    assert.doesNotMatch(
      home(),
      /yk-events-header|yk-events-toolbar|yk-events-coming-soon/
    );
    filter = "upcoming";
    assert.doesNotMatch(render(), /yk-event-card/);
    state.event.auction = {
      ...auction,
      status: "sold",
      card: { name: "Untranslated Card", image: "/card.png" }
    };
    assert.match(render(), /yk-event-card/);
    assert.match(render(), /Untranslated Card/);
    assert.match(render(), />50<\/span>/); // Upcoming edition starts at 50, independently of the last winning bid.
    const resolved = state.event.auction;
    state.event.auction = {
      ...auction,
      status: "sold",
      amount: 1260,
      mysteryV2: {
        deadline: "2099-01-09T20:00:00Z",
        chosen: null,
        options: [
          { name: "First prize", image: "/first.png" },
          { name: "Second prize", image: "/second.png" }
        ]
      }
    };
    assert.doesNotMatch(render(), /yk-event-card/);
    filter = "live";
    const pending = render();
    assert.match(pending, /First prize/);
    assert.match(pending, /Second prize/);
    assert.match(pending, /Player/);
    assert.match(pending, />1260<\/span>/);
    assert.ok(pending.includes(messages.mysteryAuction.pendingChoice));
    assert.equal(home(), "");
    state.event.auction = resolved;
    filter = "live";
    assert.doesNotMatch(render(), /yk-event-card/);
    referral = {
      event: {
        startsAt: "2099-01-01T00:00:00Z",
        endsAt: "2099-01-15T00:00:00Z"
      },
      now: Date.parse("2099-01-02T00:00:00Z")
    };
    assert.match(render(), /href="\/referral-event"/);
    assert.match(home(), /href="\/referral-event"/);
    assert.doesNotMatch(home(), /href="\/market\/auction"/);
    filter = "all";
    assert.equal((render().match(/class="yk-event-card"/g) ?? []).length, 2);
    assert.match(render(), /class="yk-title mt-3"/);
    assert.match(render(), /aria-pressed="true"[^>]*>[^<]+<span>2<\/span>/);
    assert.equal(
      (render().match(/<span>1<\/span><\/button>/g) ?? []).length,
      2
    );
    filter = "upcoming";
    assert.doesNotMatch(render(), /href="\/referral-event"/);
    state.event.auction = auction;
    assert.match(home(), /yk-home-events-strip/);
    assert.match(home(), /href="\/market\/auction"/);
    assert.match(home(), /href="\/referral-event"/);
    assert.doesNotMatch(home(), /yk-event-card|yk-event-description/);
    blackMarket = {
      event: {
        auctions: [{ endsAt: "2099-01-07T20:00:00Z" }],
        idleStatus: "closed"
      },
      now: 1
    };
    filter = "all";
    assert.match(render(), /href="\/black-market"/);
    assert.match(home(), /href="\/black-market"/);
    assert.match(render(), /aria-pressed="true"[^>]*>[^<]+<span>3<\/span>/);
    filter = "upcoming";
    assert.doesNotMatch(render(), /href="\/black-market"/);
    filter = "live";
    assert.match(render(), /href="\/black-market"/);
    const full = blackMarket.event;
    blackMarket.event = {
      timingOnly: true,
      auctions: [],
      startsAt: "1970-01-01T00:00:00Z",
      endsAt: "2099-01-07T20:00:00Z"
    };
    assert.match(home(), /href="\/black-market"/);
    assert.match(render(), /href="\/black-market"/);
    blackMarket.event = full;
    blackMarket.event.auctions = [];
    assert.doesNotMatch(home(), /href="\/black-market"/);
    assert.doesNotMatch(render(), /href="\/black-market"/);
    blackMarket.event.idleStatus = "upcoming";
    filter = "all";
    assert.match(render(), /href="\/black-market"/);
    filter = "upcoming";
    assert.match(render(), /href="\/black-market"/);
    blackMarket.event.startsAt = "2099-01-07T12:00:00Z";
    assert.match(render(), /href="\/black-market"/);
    assert.match(render(), /class="yk-event-card" data-event="black-market"/);
    assert.ok(render().includes(messages.blackMarket.tagline));
    assert.match(messages.blackMarket.tagline, /deal.*3\sLR.*3\sSSR/i);
    assert.match(render(), /01:00:00/);
    assert.doesNotMatch(home(), /href="\/black-market"/);
    const opens = Date.parse(blackMarket.event.startsAt);
    blackMarket.now = opens - 48 * 3600_000 - 1;
    assert.doesNotMatch(home(), /yk-home-market-preview/);
    blackMarket.now++;
    assert.match(home(), /yk-home-market-preview/);
    assert.match(home(), /href="\/black-market"/);
    assert.ok(home().includes(messages.blackMarket.discoverLots));
    blackMarket.now = 1;
    blackMarket.event = null;
    assert.match(render(), /href="\/black-market"/);
    assert.match(render(), /aria-pressed="true"[^>]*>[^<]+<span>1<\/span>/);
    assert.match(
      render(),
      new RegExp(
        `data-status="upcoming">${messages.blackMarket.comingSoon}</span>`
      )
    );
    assert.match(render(), new RegExp(`${messages.blackMarket.soon}</span>`));
    assert.doesNotMatch(home(), /href="\/black-market"/);
    filter = "live";
    assert.doesNotMatch(render(), /href="\/black-market"/);
    blackMarket.event = { auctions: [], idleStatus: "closed" };
    filter = "upcoming";
    assert.doesNotMatch(render(), /href="\/black-market"/);
    assert.match(render(), /aria-pressed="true"[^>]*>[^<]+<span>0<\/span>/);
    blackMarket.event.startsAt = "2099-01-07T12:00:00Z";
    assert.match(render(), /href="\/black-market"/);
    blackMarket.event.startsAt = null;
    filter = "all";
    assert.match(render(), /href="\/black-market"/);
    assert.match(
      render(),
      new RegExp(`data-status="closed">${messages.blackMarket.closed}</span>`)
    );
    assert.match(render(), new RegExp(`${messages.blackMarket.noDate}</span>`));
    sunset = { event: {}, now: 1, status: "live" };
    assert.match(render(), /href="\/boosters#gta-sunset"/);
    filter = "live";
    assert.match(render(), /href="\/boosters#gta-sunset"/);
    filter = "upcoming";
    assert.doesNotMatch(render(), /href="\/boosters#gta-sunset"/);
    sunset.status = "upcoming";
    assert.match(render(), /href="\/boosters#gta-sunset"/);

    filter = "all";
    sunset.status = "ended";
    sunset.packsExpired = false;
    const before = render();
    assert.match(
      before,
      /href="\/black-market".*?<li[^>]+><a href="\/boosters#gta-sunset"/
    );
    assert.doesNotMatch(before, /href="\/events\/black-friday"/);
    assert.match(before, /aria-pressed="true"[^>]*>[^<]+<span>4<\/span>/);

    sunset.packsExpired = true;
    blackout = { event: {}, now: 1, status: "live" };
    const after = render();
    assert.match(
      after,
      /href="\/black-market".*?<li[^>]+><a href="\/events\/black-friday"/
    );
    assert.doesNotMatch(after, /href="\/boosters#gta-sunset"/);
    assert.match(after, /aria-pressed="true"[^>]*>[^<]+<span>4<\/span>/);
    filter = "live";
    assert.match(render(), /href="\/events\/black-friday"/);

    christmasEnabled = true;
    const opening = Date.parse("2026-12-10T19:00:00Z");
    state.now = opening - 1;
    state.event.auction = auction;
    blackMarket.event = { auctions: [], idleStatus: "soon" };
    filter = "all";
    assert.match(
      render(),
      /<ul class="yk-events-grid"><li[^>]+data-event="christmas".*?href="\/market\/auction".*?href="\/referral-event".*?href="\/black-market"/
    );
    filter = "live";
    assert.doesNotMatch(render(), /data-event="christmas"/);
    filter = "upcoming";
    const upcoming = render();
    assert.match(upcoming, /data-event="christmas" data-phase="upcoming"><div/);
    assert.match(
      upcoming,
      /data-event="christmas".*?yk-event-banner-time.*?01:00:00/
    );
    assert.doesNotMatch(upcoming, /href="\/events\/christmas"/);
    assert.ok(upcoming.includes(messages.christmas.hubDescription));
    assert.doesNotMatch(upcoming, /Asta \(Christmas\)/);
    assert.ok(
      render().includes(
        'data-status="upcoming">' + messages.events.upcoming + "</span>"
      )
    );
    assert.doesNotMatch(
      home(),
      /href="\/events\/christmas"|Asta \(Christmas\)/
    );
    state.now = opening;
    assert.match(home(), /alt="Asta \(Christmas\)"[^>]*data-rarity="LR"/);
    assert.ok(home().includes(messages.events.endsIn));
    assert.match(home(), /yk-home-christmas-details.*?01:00:00/);
    assert.doesNotMatch(render(), /data-event="christmas"/);
    filter = "live";
    const liveChristmas = render();
    assert.match(
      liveChristmas,
      /data-event="christmas" data-phase="live"><a href="\/events\/christmas"/
    );
    assert.match(liveChristmas, /yk-event-banner-footer.*?01:00:00/);
    state.now = Date.parse("2026-12-25T19:00:00Z");
    assert.doesNotMatch(render(), /data-event="christmas"/);
    filter = "all";
    assert.ok(
      render().includes(
        'data-status="ended">' + messages.events.ended + "</span>"
      )
    );
  }
});

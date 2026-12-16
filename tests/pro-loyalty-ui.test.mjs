import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { fixture } from "./helpers/pr5-render.mjs";

test("the PRO settings keep the earned tier and show the current streak separately", () => {
  for (const [locale, tier, total, zero, one] of [
    [
      "fr",
      "Rubis",
      "8 mois de PRO au total",
      "0 mois consécutifs",
      "1 mois consécutif"
    ],
    [
      "en",
      "Ruby",
      "8 months of PRO in total",
      "0 consecutive months",
      "1 consecutive month"
    ]
  ]) {
    const { LoyaltyProgress } = fixture(locale).page("components/loyalty.tsx");
    for (const [streak, label] of [
      [0, zero],
      [1, one]
    ]) {
      const html = renderToStaticMarkup(
        React.createElement(LoyaltyProgress, { age: 8, streak })
      );
      assert.ok(html.includes(`<h3>${tier}</h3>`), locale);
      assert.ok(html.includes(total), locale);
      assert.ok(html.includes(`</span> ${label}</p>`), locale);
    }
  }
});

test("selecting a badge changes only the displayed tier, including the first badge at month zero", () => {
  const view = fixture("fr");
  const { LoyaltyProgress, MemberStar } = view.page("components/loyalty.tsx");
  const show = (component, badgeMonth) =>
    renderToStaticMarkup(
      React.createElement(component, {
        name: "Lynx",
        age: 8,
        streak: 3,
        badgeMonth
      })
    );
  const html = show(LoyaltyProgress, 3);
  assert.match(html, /<h3>Rubis<\/h3>/);
  assert.match(html, /Badge affiché<\/small><b>Or<\/b>/);
  assert.match(html, /Shinobi à 9 mois/);
  assert.match(html, /role="switch" aria-checked="false"/);
  const buttons = html.match(/<button[^>]*class="yl-choose"[^>]*>/g) ?? [];
  assert.equal(buttons.length, 13);
  buttons.forEach((button, month) =>
    assert.equal(button.includes(" disabled="), month > 8, button)
  );
  assert.match(html, /aria-pressed="true" aria-label="Afficher Or"/);
  assert.match(
    show(LoyaltyProgress, null),
    /role="switch" aria-checked="true"/
  );
  assert.match(show(MemberStar, 3), /data-badge="Or"/);
  assert.match(show(MemberStar, 0), /data-badge="Azur"/);
  for (const choice of [null, 12, -1, 1.5])
    assert.match(show(MemberStar, choice), /data-badge="Rubis"/);
});

test("the badge identifies the worn tier and the highest earned tier without duplicating matching names", () => {
  for (const [locale, gold, level, monarch] of [
    ["fr", "Or", "Palier 13 / 13", "Monarque"],
    ["en", "Gold", "Tier 13 / 13", "Monarch"]
  ]) {
    const { MemberStar } = fixture(locale).page("components/loyalty.tsx");
    function accessibleName(badgeMonth) {
      const html = renderToStaticMarkup(
        React.createElement(MemberStar, {
          name: "BBDOU",
          age: 15,
          streak: 3,
          badgeMonth
        })
      );
      return html.match(/aria-label="([^"]+)"/)?.[1];
    }
    assert.equal(
      accessibleName(3),
      ["BBDOU", "Yokkai PRO", gold, level, monarch].join(" · ")
    );
    for (const choice of [null, 12])
      assert.equal(
        accessibleName(choice),
        ["BBDOU", "Yokkai PRO", monarch].join(" · ")
      );
  }
});

test("PRO admins can display all 13 tiers without changing their earned tier", () => {
  for (const locale of ["fr", "en"]) {
    const { LoyaltyProgress, MemberStar } = fixture(locale).page(
      "components/loyalty.tsx"
    );
    const props = { age: 0, streak: 0, badgeMonth: 12 };
    const html = renderToStaticMarkup(
      React.createElement(LoyaltyProgress, { ...props, canChooseAny: true })
    );
    const choices = html.match(/<button[^>]*class="yl-choose"[^>]*>/g) ?? [];
    assert.equal(choices.length, 13);
    assert.ok(choices.every(button => !button.includes("disabled")));
    assert.match(choices[12], /aria-pressed="true"/);
    assert.doesNotMatch(html, /yl-future/);
    assert.match(html, /<h3>Azur[e]?<\/h3>/);
    assert.match(html, /admin/);
    const star = badgeMonth =>
      renderToStaticMarkup(
        React.createElement(MemberStar, {
          ...props,
          name: "Lynx",
          badgeMonth,
          badgeOverride: true
        })
      );
    assert.match(star(12), /data-badge="Monarque"/);
    assert.match(
      star(12),
      /aria-label="Lynx · Yokkai PRO · (Monarque|Monarch) · (Palier|Tier) 1 \/ 13 · Azure?"/
    );
    for (const n of [13, -1, 1.5]) assert.match(star(n), /data-badge="Azur"/);
  }
});

test("Gros tirages use the same Azur artwork at activation and when re-equipped", () => {
  const { StyledPlayerName } = fixture("fr").page(
    "components/styled-player-name.tsx"
  );
  const render = extra =>
    renderToStaticMarkup(
      React.createElement(StyledPlayerName, {
        name: "Kazi",
        cosmetics: { active: true, style: {}, ...extra }
      })
    );
  for (const extra of [{ proMonths: 0 }, { proMonths: 8, proBadgeMonth: 0 }]) {
    const html = render(extra);
    assert.match(html, /data-badge="Azur"/);
    assert.match(html, /src="\/loyalty\/azur.svg" width="24" height="24"/);
    assert.doesNotMatch(html, /yk-profile-pro-badge-seal/);
  }
  assert.match(
    render({ proMonths: 0, proBadgeMonth: 12, proBadgeOverride: true }),
    /data-badge="Monarque"/
  );
  assert.match(render({}), /yk-profile-pro-badge-seal/);
});

test("the PRO gallery points members directly to their own badge picker", () => {
  for (const [locale, text] of [
    ["fr", "Choisir mon badge"],
    ["en", "Choose my badge"]
  ]) {
    const { LoyaltyShowcase, LoyaltyProgress } = fixture(locale).page(
      "components/loyalty.tsx"
    );
    const gallery = signedIn =>
      renderToStaticMarkup(React.createElement(LoyaltyShowcase, { signedIn }));
    assert.ok(gallery(true).includes(text));
    assert.match(gallery(true), /href="\/settings#pro-badges"/);
    assert.doesNotMatch(gallery(false), /settings#pro-badges/);
    const panel = renderToStaticMarkup(
      React.createElement(LoyaltyProgress, { age: 0, streak: 0 })
    );
    assert.match(panel, /id="pro-badges" class="yl-progress"/);
  }
});

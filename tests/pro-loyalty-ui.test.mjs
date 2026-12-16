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

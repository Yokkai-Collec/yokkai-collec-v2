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

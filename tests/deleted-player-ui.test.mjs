import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";

const require = createRequire(import.meta.url);
function load(file) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync("app/admin/players/" + file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText,
    {
      exports,
      require(name) {
        if (name === "next/navigation") return { useRouter: () => ({}) };
        if (name.startsWith("@/") || name.startsWith(".")) return {};
        return require(name);
      }
    }
  );
  return exports;
}
export function archivedPreview(locale) {
  const { playerDetailFromRpc } = load("player-data.ts");
  const { PlayerManager } = load("player-manager.tsx");
  const messages = JSON.parse(
    readFileSync("messages/" + locale + ".json", "utf8")
  );
  const archived = playerDetailFromRpc({
    userId: "10000000-0000-4000-8000-000000000001",
    pseudo: "FormerPlayer",
    email: "former@example.test",
    deletedAt: "2026-12-18T22:00:29Z"
  });
  const expired = playerDetailFromRpc({
    userId: "10000000-0000-4000-8000-000000000002",
    deletedAt: "2026-09-01T22:00:29Z"
  });
  return renderToStaticMarkup(
    React.createElement(
      NextIntlClientProvider,
      { locale, messages, timeZone: "UTC" },
      React.createElement(PlayerManager, {
        players: [archived, expired],
        selected: archived
      })
    )
  );
}
test("deleted players have localized read-only rows and detail, including expired identities", () => {
  for (const lang of ["fr", "en"]) {
    const html = archivedPreview(lang);
    assert.equal(
      html.split(lang === "fr" ? "Compte supprimé" : "Deleted account").length,
      4
    );
    assert.match(html, lang === "fr" ? /Identité expirée/ : /Identity expired/);
    assert.doesNotMatch(html, /<button|<a |<form|Karas|View player/);
  }
});

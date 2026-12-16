import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";
import ts from "typescript";
import { intl } from "./i18n.mjs";

const require = createRequire(import.meta.url);
function load(file, mocks = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: 1, target: 9, jsx: 4 }
    }).outputText,
    { exports, require: name => mocks[name] ?? require(name) }
  );
  return exports;
}
export const wallReactions = load("components/use-wall-reactions.tsx", {
  "next-intl": intl,
  "@/lib/ui/reaction-emojis": load("lib/ui/reaction-emojis.ts")
});

export function wallReplyContent(mocks) {
  return load("components/wall-reply-content.tsx", {
    "next-intl": intl,
    "@/components/loyalty": { MemberStar: () => null },
    ...mocks
  });
}

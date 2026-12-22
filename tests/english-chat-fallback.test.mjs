import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("player chat load and polling fallbacks are English", () => {
  const source = readFileSync(
    new URL("../components/auction-chat-panel.tsx", import.meta.url),
    "utf8"
  );
  assert.doesNotMatch(source, /Chat indisponible\./);
  assert.match(
    source,
    /setError\(e instanceof Error \? e\.message : "Chat unavailable\."\)/
  );
  assert.match(source, /const refresh = \(\) => void load\(\)/);
  assert.match(source, /window\.requestAnimationFrame\(refresh\)/);
  assert.match(source, /window\.setInterval\(refresh,/);
});

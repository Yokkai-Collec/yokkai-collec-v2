import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import { readFileSync } from "node:fs";
const code = ts.transpileModule(
  readFileSync(
    new URL("../lib/ui/market-request-drafts.ts", import.meta.url),
    "utf8"
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.Latest
    }
  }
).outputText;
const { collectRequestCards, isRequestPrice, isRequestPriceInput } =
  await import(
    "data:text/javascript;base64," + Buffer.from(code).toString("base64")
  );
const cards = Array.from({ length: 135 }, (_, i) => ({
  id: String(i),
  name: "Card " + i
}));
test("all filtered catalogue pages are selected with exact filters and deterministic pagination", async () => {
  const calls = [];
  const filters = {
    query: "Hunter x Hunter",
    category: ["ANIME/MANGA"],
    rarity: ["SSR", "LR"]
  };
  const result = await collectRequestCards(
    async args => {
      calls.push(args);
      return {
        total: cards.length,
        cards: cards.slice((args.page - 1) * 60, args.page * 60)
      };
    },
    filters,
    new AbortController().signal
  );
  assert.deepEqual(result, cards);
  assert.deepEqual(
    calls,
    [1, 2, 3].map(page => ({ ...filters, page, pageSize: 60 }))
  );
});
test("selection never returns a truncated catalogue, changed result or incomplete page set", async () => {
  await assert.rejects(
    collectRequestCards(
      async () => ({ total: 1001, cards: [] }),
      {},
      new AbortController().signal
    ),
    /REQUEST_BATCH_TOO_LARGE/
  );
  await assert.rejects(
    collectRequestCards(
      async ({ page }) => ({
        total: page === 1 ? 135 : 134,
        cards: cards.slice(0, 60)
      }),
      {},
      new AbortController().signal
    ),
    /REQUEST_CATALOGUE_CHANGED/
  );
  await assert.rejects(
    collectRequestCards(
      async () => ({ total: 135, cards: [] }),
      {},
      new AbortController().signal
    ),
    /REQUEST_CATALOGUE_CHANGED/
  );
  await assert.rejects(
    collectRequestCards(
      async () => ({ total: 80, cards: cards.slice(0, 60) }),
      {},
      new AbortController().signal
    ),
    /REQUEST_CATALOGUE_CHANGED/
  );
  let page = 0;
  await assert.rejects(
    collectRequestCards(
      async () => {
        if (++page === 2) throw new Error("Read failed");
        return { total: 135, cards: cards.slice(0, 60) };
      },
      {},
      new AbortController().signal
    ),
    /Read failed/
  );
});
test("closing a selection cancels subsequent catalogue pages and empty results remain empty", async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    collectRequestCards(
      async () => {
        calls++;
        controller.abort();
        return { total: 135, cards: cards.slice(0, 60) };
      },
      {},
      controller.signal
    ),
    { name: "AbortError" }
  );
  assert.equal(calls, 1);
  assert.deepEqual(
    await collectRequestCards(
      async () => ({ cards: [], total: 0 }),
      {},
      new AbortController().signal
    ),
    []
  );
});
test("price entry accepts only digits and publication requires valid integer Karas amounts", () => {
  for (const value of ["", "0", "10", "8000", "2147483647"])
    assert.equal(isRequestPriceInput(value), true, value);
  for (const value of [
    "e",
    "1e3",
    "1E3",
    "-10",
    "+10",
    "1.5",
    "8 000",
    "１２",
    "12345678901"
  ])
    assert.equal(isRequestPriceInput(value), false, value);
  for (const value of ["10", "00010", "8000", "2147483647"])
    assert.equal(isRequestPrice(value), true, value);
  for (const value of ["", "0", "9", "1e3", "1.5", "-10", "2147483648"])
    assert.equal(isRequestPrice(value), false, value);
});

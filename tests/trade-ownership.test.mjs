import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function load(file, require = () => ({})) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText,
    { exports, require }
  );
  return exports;
}
const groups = load("lib/ui/collection-groups.ts");
const { tradeOwnershipIndex } = load("lib/ui/trade-ownership.ts", () => groups);

test("trade ownership distinguishes catalogue IDs and normal, Shiny and Infinity copies", () => {
  const base = { id: "gojo", rarity: "SSR", shiny: false, isEvolved: false };
  const shiny = { ...base, shiny: true };
  const infinity = { ...base, shiny: true, isEvolved: true };
  const index = tradeOwnershipIndex([
    { ...base, count: 2 },
    base,
    { ...shiny, count: 4 },
    infinity
  ]);
  assert.equal(index.variants.get(groups.collectionGroupKey(base)), 3);
  assert.equal(index.variants.get(groups.collectionGroupKey(shiny)), 4);
  assert.equal(index.variants.get(groups.collectionGroupKey(infinity)), 1);
  assert.equal(
    index.variants.has(groups.collectionGroupKey({ ...base, id: "other" })),
    false
  );
  assert.equal(index.catalogue.has("gojo"), true);
  assert.equal(index.catalogue.has("other"), false);
  const onlyNormal = tradeOwnershipIndex([base]);
  assert.equal(
    onlyNormal.variants.has(groups.collectionGroupKey(shiny)),
    false
  );
  assert.equal(onlyNormal.catalogue.has(shiny.id), true);
  assert.equal(tradeOwnershipIndex([]).variants.size, 0);
});

test("trade page looks up the receiving side of active offers in bounded batches", async () => {
  const card = { id: "owned", rarity: "SSR", shiny: false };
  const ids = [];
  const received = Array.from({ length: 101 }, (_, i) => ({
    ...card,
    id: i === 0 ? card.id : String(i)
  }));
  const offers = [
    {
      incoming: true,
      status: "pending",
      offeredCards: received,
      requestedCards: [{ id: "giving" }]
    },
    {
      incoming: false,
      status: "quarantined",
      offeredCards: [],
      requestedCards: [card]
    },
    {
      incoming: true,
      status: "accepted",
      offeredCards: [{ id: "past" }],
      requestedCards: []
    }
  ];
  const { listTradeOffersPage } = load(
    "lib/data/trades.ts",
    name =>
      ({
        "@/utils/supabase/client": { createClient: () => ({ rpc() {} }) },
        "@/lib/data/rpc-pages.mjs": {
          readRpcPages: async () => ({ data: offers })
        },
        "@/lib/data/cards": { withLiveCardFranchises: async cards => cards },
        "@/lib/data/trade-offer-ownership": load(
          "lib/data/trade-offer-ownership.ts",
          dependency =>
            ({
              "@/lib/ui/trade-ownership": { tradeOwnershipIndex },
              "@/lib/data/collection-pages": {
                getCollectionOwnedCopies: async batch => {
                  ids.push(...batch);
                  assert.ok(batch.length <= 100);
                  return batch.includes(card.id) ? [card] : [];
                }
              }
            })[dependency] ?? {}
        )
      })[name] ?? {}
  );
  const { items } = await listTradeOffersPage();
  assert.equal(ids.length, 101);
  assert.ok(!ids.includes("giving") && !ids.includes("past"));
  for (const offer of items.slice(0, 2))
    assert.equal(
      offer.receivedOwnership.get(groups.collectionGroupKey(card)),
      1
    );
  assert.equal(items[2].receivedOwnership, undefined);
});

test("conditional trade refreshes isolate panels and partners and recheck ownership", async () => {
  const requests = [];
  let checks = 0;
  let denied = false;
  const rpc = async (name, args) => {
    requests.push(args);
    if (denied) return { error: { message: "FRIENDS_ONLY" } };
    if (args.p_revision) return { data: { revision: args.p_revision } };
    if (name === "get_trade_context_if_changed")
      return {
        data: { revision: "ctx", context: { friend: { id: args.p_friend_id } } }
      };
    assert.equal(name, "get_trade_offers_if_changed");
    return {
      data: {
        revision: "one",
        page: {
          items: [{ id: "pending", offeredCards: [], requestedCards: [] }],
          nextCursor: null
        }
      }
    };
  };
  const { createTradeReads } = load(
    "lib/data/trades.ts",
    name =>
      ({
        "@/utils/supabase/client": { createClient: () => ({ rpc }) },
        "@/lib/data/trade-context": { expandTradeContext: v => v },
        "@/lib/data/cards": { withLiveCardFranchises: async c => c },
        "@/lib/data/trade-offer-ownership": {
          withTradeOfferOwnership: async (_items, v) => {
            checks++;
            return v;
          }
        }
      })[name] ?? {}
  );
  const reads = createTradeReads();
  await reads.offers(null);
  assert.equal((await reads.offers(null)).items[0].id, "pending");
  assert.equal(checks, 2);
  await reads.offers({ id: "next" });
  await createTradeReads().offers(null);
  const a = await reads.context("a");
  assert.equal(await reads.context("a"), a);
  assert.equal((await reads.context("b")).friend.id, "b");
  assert.deepEqual(
    requests.map(r => r.p_revision),
    [null, "one", null, null, null, "ctx", null]
  );
  denied = true;
  await assert.rejects(reads.context("b"));
  await assert.rejects(reads.offers(null));
});

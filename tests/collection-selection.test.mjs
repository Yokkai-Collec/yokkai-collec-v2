import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const groups = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../lib/ui/collection-groups.ts", import.meta.url),
      "utf8"
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020
      }
    }
  ).outputText,
  groups
);
const context = {
  exports: {},
  require: name => {
    assert.equal(name, "@/lib/ui/collection-groups");
    return groups.exports;
  }
};
vm.runInNewContext(
  ts.transpileModule(
    readFileSync(
      new URL("../lib/ui/collection-selection.ts", import.meta.url),
      "utf8"
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020
      }
    }
  ).outputText,
  context
);
const {
  loadCollectionSelection,
  loadBinderSelection,
  loadBinderDuplicates,
  duplicateCopies,
  selectableCopies,
  unlockableCopies
} = context.exports;
const copy = (i, extra = {}) => ({
  id: `card-${i}`,
  instanceId: `copy-${i}`,
  ...extra
});
const active = () => true;

test("large selection uses one compact read instead of screen-page loops", async () => {
  let reads = 0;
  const copies = Array.from({ length: 100000 }, (_, i) => copy(i));
  const result = await loadCollectionSelection(
    {
      selection: async () => {
        reads++;
        return copies;
      },
      page: async () => assert.fail("No per-page reads for a large selection")
    },
    {},
    active
  );
  assert.equal(result.length, 100000);
  assert.equal(reads, 1);
});

test("Binder duplicates span every page, exclude unique variants and retain whole-binder counters", async () => {
  const catalogue = Array.from({ length: 73 }, (_, i) => ({
    id: `card-${i}`,
    owned: true
  }));
  const make = (i, suffix, extra = {}) => ({
    ...copy(i),
    rarity: "SSR",
    instanceId: `${i}-${suffix}`,
    ...extra
  });
  const calls = [];
  const result = await loadBinderDuplicates(
    async (page, size) => {
      calls.push(page);
      return {
        items: catalogue.slice((page - 1) * size, page * size),
        total: catalogue.length,
        binderTotal: 500,
        binderOwned: 73
      };
    },
    async ids =>
      ids.flatMap(id => {
        const i = Number(id.split("-")[1]);
        if (i === 1)
          return [
            make(i, "a"),
            make(i, "b"),
            make(i, "unique-shiny", { shiny: true })
          ];
        if (i === 65) return [make(i, "a"), make(i, "b")];
        if (i === 3)
          return [make(i, "locked", { locked: true }), make(i, "free")];
        if (i === 4)
          return [
            make(i, "normal"),
            make(i, "unique-infinity", { isEvolved: true })
          ];
        if (i === 5)
          return [
            make(i, "a", { rarity: "LR" }),
            make(i, "b", { rarity: "LR", shiny: true })
          ];
        return [make(i, "only")];
      }),
    active
  );
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(
    Array.from(result.page.items, card => card.id),
    ["card-1", "card-3", "card-5", "card-65"]
  );
  assert.equal(result.page.total, 4);
  assert.equal(result.page.binderTotal, 500);
  assert.equal(result.page.binderOwned, 73);
  assert.equal(result.copies.length, 8);
  assert.ok(result.copies.every(copy => !copy.instanceId.includes("unique")));
  assert.equal(selectableCopies(result.copies, () => false).length, 7);
});

test("Distinct variants alone never count as duplicates", () => {
  assert.equal(
    duplicateCopies([
      { ...copy(1), rarity: "SSR" },
      { ...copy(1), rarity: "SSR", instanceId: "shiny", shiny: true },
      { ...copy(1), rarity: "SSR", instanceId: "infinity", isEvolved: true }
    ]).length,
    0
  );
});

test("compact binder duplicates retain full-binder counters with one metadata page", async () => {
  let metadataReads = 0;
  const result = await loadBinderDuplicates(
    async (page, size) => {
      assert.equal(page, 1);
      assert.equal(size, 1);
      metadataReads++;
      return { items: [], total: 3, binderTotal: 500, binderOwned: 73 };
    },
    async () => assert.fail("Compact selection already contains all copies"),
    active,
    async () => [copy(1), copy(1, { instanceId: "second" }), copy(2)]
  );
  assert.equal(metadataReads, 1);
  assert.equal(result.page.binderTotal, 500);
  assert.equal(result.page.binderOwned, 73);
  assert.equal(result.page.total, 1);
  assert.equal(result.copies.length, 2);
});

test("All reads every filtered collection page and every duplicate copy, with bounded requests", async () => {
  const groups = Array.from({ length: 137 }, (_, i) => ({
    key: `group-${i}`,
    copies: [copy(i)]
  }));
  groups[61].copies.push(copy("duplicate"));
  const filters = {
    query: "Dragon Ball",
    rarity: ["LR"],
    category: ["ANIME/MANGA"],
    cosmetic: { id: "filter_ice" }
  };
  const calls = [];
  const result = await loadCollectionSelection(
    {
      page: async (actual, position) => {
        assert.equal(actual, filters);
        calls.push(position);
        const offset = position.after
          ? Number(position.after.split("-")[1]) + 1
          : position.offset;
        const page = groups.slice(offset, offset + position.limit);
        return {
          total: groups.length,
          groups: page,
          next: offset + page.length < groups.length ? page.at(-1).key : null
        };
      }
    },
    filters,
    active
  );
  assert.equal(result.length, 138);
  assert.equal(new Set(result.map(c => c.instanceId)).size, 138);
  assert.equal(calls.length, 3);
  assert.ok(calls.every(call => call.limit <= 60));
  assert.equal(calls[1].after, "group-59");
});

test("All in a binder loads only that binder's owned card pages and all their copies", async () => {
  const cards = Array.from({ length: 125 }, (_, i) => ({
    id: `card-${i}`,
    owned: true
  }));
  const calls = [];
  const result = await loadBinderSelection(
    async (page, size) => {
      calls.push(page);
      return {
        items: cards.slice((page - 1) * size, page * size),
        total: cards.length
      };
    },
    async ids => {
      assert.ok(ids.length <= 60);
      return ids.flatMap(id => [copy(id), copy(`${id}-duplicate`)]);
    },
    active
  );
  assert.equal(result.length, 250);
  assert.deepEqual(calls, [1, 2, 3]);
});

test("Unlock selection includes every locked copy across pages and excludes auctions", async () => {
  const locked = Array.from({ length: 100000 }, (_, i) =>
    copy(i, { locked: true })
  );
  const result = await loadCollectionSelection(
    {
      selection: async () => [
        ...locked,
        copy("free"),
        copy("auction", { locked: true, frozen: true }),
        copy("local-auction", { locked: true })
      ]
    },
    { lockedOnly: true },
    active
  );
  const selected = unlockableCopies(result, id => id === "copy-local-auction");
  assert.equal(selected.length, locked.length);
  assert.equal(selected.at(-1), locked.at(-1));
});

test("Locked, server-frozen and locally frozen copies are never selected", () => {
  const available = copy("free");
  const result = selectableCopies(
    [
      available,
      copy("locked", { locked: true }),
      copy("auction", { frozen: true }),
      copy("local-auction")
    ],
    id => id === "copy-local-auction"
  );
  assert.equal(result.length, 1);
  assert.equal(result[0], available);
});

test("A failed later page rejects the whole selection instead of accepting a subset", async () => {
  let call = 0;
  await assert.rejects(
    loadCollectionSelection(
      {
        page: async () => {
          if (++call === 2) throw new Error("offline");
          return {
            total: 2,
            groups: [{ key: "first", copies: [copy(1)] }],
            next: "first"
          };
        }
      },
      {},
      active
    ),
    /offline/
  );
  await assert.rejects(
    loadBinderSelection(
      async () => ({ items: [{ id: "card-1", owned: true }], total: 1 }),
      async () => null,
      active
    ),
    /COLLECTION_PAGE_INVALID/
  );
});

test("Changing context cancels an in-flight selection before any further reads", async () => {
  let current = true;
  let requests = 0;
  await assert.rejects(
    loadCollectionSelection(
      {
        page: async () => {
          requests++;
          current = false;
          return {
            total: 2,
            groups: [{ key: "first", copies: [copy(1)] }],
            next: "first"
          };
        }
      },
      {},
      () => current
    ),
    /SELECTION_CANCELLED/
  );
  assert.equal(requests, 1);
});

test("An unexpectedly empty page rejects rather than looping forever", async () => {
  await assert.rejects(
    loadCollectionSelection(
      { page: async () => ({ total: 1, groups: [], next: null }) },
      {},
      active
    ),
    /COLLECTION_PAGE_INVALID/
  );
  await assert.rejects(
    loadBinderSelection(
      async () => ({ total: 1, items: [] }),
      async () => [],
      active
    ),
    /COLLECTION_PAGE_INVALID/
  );
});

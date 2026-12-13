import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

const parse = file =>
  ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX
  );

test("binder reads skip the hidden grid, reuse initial counts and refresh counts after a mutation", async () => {
  const loadedModule = { exports: {} };
  const react = {
    useState: initial => [initial, () => {}],
    useMemo: fn => fn(),
    useEffect: fn => fn()
  };
  const source = readFileSync("lib/ui/collection-pages.ts", "utf8");
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText,
    { exports: loadedModule.exports, require: () => react }
  );
  const reads = [];
  const loadPage = loadedModule.exports.collectionPageReader(
    {
      async page(_, options) {
        reads.push(options);
        if (reads.length === 3) throw new Error("offline");
        return { next: "cursor" };
      }
    },
    JSON.stringify({ filters: {}, pageSize: 24 })
  );
  const first = loadPage(1);
  assert.equal(first, loadPage(1));
  await first;
  await loadPage(2);
  assert.equal(reads[1].after, "cursor");
  assert.equal(first, loadPage(1));
  await assert.rejects(loadPage(3), /offline/);
  await loadPage(3);
  await loadPage(4);
  await loadPage(5);
  assert.notEqual(first, loadPage(1));
  assert.equal(reads.length, 7);
  const calls = [];
  const adapter = Object.fromEntries(
    ["page", "counts", "ownedCopies", "licenseCopies"].map(name => [
      name,
      async () => {
        calls.push(name);
        return null;
      }
    ])
  );
  const initialCounts = { copies: 100000 };
  function read(loadGrid, version, license) {
    calls.length = 0;
    return loadedModule.exports.useCollectionPages(
      { adapter, initialCounts, version },
      {
        filters: {},
        page: 1,
        pageSize: 24,
        loadGrid,
        license,
        ownedCardIds: license ? ["card"] : []
      }
    );
  }
  assert.equal(read(false, 0, "series:test").counts, initialCounts);
  assert.deepEqual(calls, ["ownedCopies", "licenseCopies"]);
  read(true, 0, null);
  assert.deepEqual(calls, ["page"]);
  read(false, 1, "series:test");
  assert.deepEqual(calls, ["counts", "ownedCopies", "licenseCopies"]);
});
function find(ast, match) {
  let result;
  function visit(node) {
    if (!result && match(node)) result = node;
    ts.forEachChild(node, visit);
  }
  visit(ast);
  assert.ok(result);
  return result;
}

test("unrelated Game renders neither cancel nor repeat binder reads; filters, pages and mutations still reload", async () => {
  const game = parse("components/game.tsx");
  const collection = parse("components/collection.tsx");
  const child = find(
    game,
    node =>
      ts.isJsxSelfClosingElement(node) &&
      node.tagName.getText(game) === "CollectionView"
  );
  const cardsExpression = child.attributes.properties
    .find(node => node.name?.getText(game) === "cards")
    .initializer.expression.getText(game);
  const emptyName = cardsExpression.match(/serverPages\s*\?\s*(\w+)\s*:/)?.[1];
  const declaration = emptyName
    ? find(
        game,
        node =>
          ts.isVariableDeclaration(node) &&
          node.name.getText(game) === emptyName
      )
    : null;
  const effect = find(
    collection,
    node =>
      ts.isCallExpression(node) &&
      node.expression.getText(collection) === "useEffect" &&
      node.arguments[0]?.getText(collection).includes("const options =") &&
      node.arguments[0]
        .getText(collection)
        .includes("loadPaniniAlbumCards(options)")
  );
  const calls = [],
    timers = new Map(),
    busy = [],
    shown = [];
  let timerId = 0,
    previousDeps,
    cleanup;
  const context = vm.createContext({
    serverPages: true,
    renderedCollection: [],
    viewMode: "panini",
    selectedLicense: "series:fixture",
    query: "",
    category: [],
    rarity: [],
    sort: "rarity",
    pagesAdapter: {},
    binderDuplicateKey: "version:0",
    duplicatesOnly: false,
    activePaniniPage: 1,
    paniniPageSize: 24,
    hideMissingCards: false,
    requestableOnly: false,
    requestRevision: 0,
    loadPaniniAlbumCards: options =>
      new Promise(resolve => calls.push({ options, resolve })),
    setPaniniBusy: value => busy.push(value),
    setPaniniError: () => {},
    setPaniniCards: value => shown.push(value),
    gameErrorKey: error => error.message,
    window: {
      setTimeout: fn => {
        const id = ++timerId;
        timers.set(id, fn);
        return id;
      },
      clearTimeout: id => timers.delete(id)
    }
  });
  // Evaluate the actual prop expression and its module-level constant, so a
  // fresh [] on every Game render reproduces the original cancellation loop.
  if (declaration) {
    const code = `const ${declaration.getText(game)};`;
    vm.runInContext(
      ts.transpileModule(code, {
        compilerOptions: { target: ts.ScriptTarget.ES2022 }
      }).outputText,
      context
    );
  }
  const body = ts.transpileModule(
    `const binderEffect = ${effect.arguments[0].getText(collection)};`,
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }
  ).outputText;
  vm.runInContext(body, context);
  const depsExpression = effect.arguments[1].getText(collection);
  function render() {
    context.cards = vm.runInContext(cardsExpression, context);
    const deps = vm.runInContext(depsExpression, context);
    if (
      !previousDeps ||
      deps.some((value, i) => !Object.is(value, previousDeps[i]))
    ) {
      cleanup?.();
      previousDeps = deps;
      cleanup = vm.runInContext("binderEffect()", context);
    }
    for (const [id, callback] of timers) {
      timers.delete(id);
      callback();
    }
  }
  const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  render();
  for (let i = 0; i < 10; i++) render();
  assert.equal(
    calls.length,
    1,
    "clock/balance parent updates must keep the initial request alive"
  );
  calls[0].resolve({ items: ["first"], total: 48 });
  await flush();
  for (let i = 0; i < 10; i++) render();
  assert.equal(calls.length, 1);
  assert.deepEqual(busy, [true, false]);
  assert.deepEqual(
    shown.map(value => value.items),
    [["first"]]
  );

  context.activePaniniPage = 2;
  render();
  assert.equal(calls.at(-1).options.page, 2);
  context.query = "gojo";
  context.binderDuplicateKey = "version:0|gojo";
  context.activePaniniPage = 1;
  render();
  assert.equal(calls.at(-1).options.query, "gojo");
  calls[1].resolve({ items: ["stale-page"], total: 48 });
  calls[2].resolve({ items: ["filtered"], total: 1 });
  await flush();
  assert.deepEqual(
    shown.map(value => value.items),
    [["first"], ["filtered"]]
  );
  context.binderDuplicateKey = "version:1|gojo";
  render();
  assert.equal(calls.length, 4, "a mutation still refreshes the binder");
  calls[3].resolve({ items: ["updated"], total: 1 });
  await flush();
  context.serverPages = false;
  context.renderedCollection = [{ instanceId: "new-copy" }];
  render();
  assert.equal(
    calls.length,
    5,
    "a changed full-collection snapshot still reloads in fallback mode"
  );
  calls[4].resolve({ items: ["fallback-updated"], total: 1 });
  await flush();
  cleanup?.();
});

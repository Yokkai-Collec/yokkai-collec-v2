import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function load(file, storage, simulation) {
  const exports = {};
  const code = ts.transpileModule(
    readFileSync(
      new URL(
        "../app/design-system/mystery-auction-v2/" + file,
        import.meta.url
      ),
      "utf8"
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        jsx: ts.JsxEmit.ReactJSX
      }
    }
  ).outputText;
  vm.runInNewContext(code, {
    exports,
    Event,
    localStorage: storage,
    window: new EventTarget(),
    require: name =>
      name === "@/lib/ui/mystery-v2-rules"
        ? load("../../../lib/ui/mystery-v2-rules.ts")
        : name === "./simulation"
          ? simulation
          : {}
  });
  return exports;
}

test("Mystery V2 restores the settled Shiny rate exactly once, including a pending double choice", () => {
  const data = new Map();
  const storage = {
    getItem: key => data.get(key),
    setItem: (key, value) => data.set(key, value)
  };
  const sim = load("simulation.ts");
  const reload = () => load("choices.tsx", storage, sim);
  const auction = { ...sim.start("legendary", 19), count: 100 };
  const result = {
    id: "normal",
    edition: "legendary",
    winner: sim.me,
    price: 1500,
    closedAt: Date.now(),
    fallback: 0,
    rarity: "LR",
    shiny: false
  };
  const rate = () => sim.shinyRate(reload().restoredShinyMisses());
  assert.equal(reload().restoredShinyMisses(), undefined);
  reload().recordReveal(result, auction);
  assert.equal(rate(), 100);
  reload().resolveReveal(result.id, 1);
  assert.equal(rate(), 100);
  reload().recordReveal(
    { ...result, id: "shiny", shiny: true },
    { ...auction, misses: 20 }
  );
  assert.equal(rate(), 1);
  reload().recordReveal(result, auction);
  assert.equal(rate(), 1);
  reload().recordReveal(
    { ...result, id: "classic", edition: "classic" },
    sim.start("classic", 0)
  );
  assert.equal(rate(), 1);
});

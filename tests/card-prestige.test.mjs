import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("visible frames deduplicate, page and ignore responses from before a transfer", async () => {
  const jobs = [],
    calls = [];
  let invalidate, authChanged;
  const client = {
    rpc: (fn, args) =>
      new Promise(resolve => calls.push({ fn, args, resolve })),
    auth: {
      onAuthStateChange: fn => {
        authChanged = fn;
      }
    }
  };
  const context = {
    exports: {},
    setTimeout: fn => jobs.push(fn),
    require(name) {
      if (name === "@/utils/supabase/client")
        return { createClient: () => client };
      if (name === "@/lib/data/player-state")
        return {
          subscribePlayerSnapshotInvalidation: fn => {
            invalidate = fn;
          }
        };
      throw new Error(name);
    }
  };
  const source = readFileSync(
    new URL("../lib/data/card-prestige.ts", import.meta.url),
    "utf8"
  );
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    }).outputText,
    context
  );
  const subscribe = context.exports.subscribeCardPrestige;
  const states = [];
  const badges = [];
  const leave = subscribe("i:copy", v => states.push(v));
  const leaveSecond = subscribe("i:copy", (_, frame, stage) =>
    badges.push([frame, stage])
  );
  const off = Array.from({ length: 500 }, (_, i) =>
    subscribe("c:" + i, () => {})
  );
  assert.equal(jobs.length, 1);
  const first = jobs.shift()();
  assert.equal(calls[0].fn, "get_visible_card_prestige");
  assert.deepEqual([...calls[0].args.p_instances], ["copy"]);
  assert.equal(calls[0].args.p_catalogue.length, 499);
  calls[0].resolve({ data: ["i:copy", { token: "i:copy", stage: 3 }] });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual([...calls[1].args.p_catalogue], ["499"]);
  calls[1].resolve({ data: [] });
  await first;
  assert.deepEqual(states, [false, true]);
  assert.deepEqual(badges.at(-1), [undefined, 3]);
  subscribe("i:copy", (_, frame, stage) => badges.push([frame, stage]))();
  assert.deepEqual(badges.at(-1), [undefined, 3]);
  off.forEach(stop => stop());
  invalidate(["collection"], "lock");
  assert.equal(jobs.length, 0);
  invalidate(["collection"]);
  assert.deepEqual(states, [false, true, false]);
  assert.deepEqual(badges.at(-1), [undefined, undefined]);
  const stale = jobs.shift()();
  authChanged("SIGNED_OUT", null);
  calls[2].resolve({ data: ["i:copy"] });
  await stale;
  assert.equal(states.at(-1), false);
  leave();
  leaveSecond();
  await jobs.shift()();
  assert.equal(calls.length, 3);
});

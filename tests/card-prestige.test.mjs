import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

function setupPrestige() {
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
  return {
    subscribe: context.exports.subscribeCardPrestige,
    jobs,
    calls,
    authChanged,
    invalidate
  };
}

test("cards mounted before session restoration wait for the signed-in player", async () => {
  const { subscribe, jobs, calls, authChanged } = setupPrestige();
  const states = [];
  subscribe("i:copy", active => states.push(active));
  for (const run of jobs.splice(0)) run();
  assert.equal(calls.length, 0);

  authChanged("INITIAL_SESSION", { user: { id: "player" } });
  assert.equal(jobs.length, 1);
  const request = jobs.shift()();
  assert.equal(calls.length, 1);
  calls[0].resolve({ data: ["i:copy"] });
  await request;
  assert.deepEqual(states, [false, true]);
});

test("guests never request frames and sign-in loads only cards still displayed", async () => {
  const { subscribe, jobs, calls, authChanged, invalidate } = setupPrestige();
  authChanged("INITIAL_SESSION", null);
  subscribe("c:old", () => {})();
  subscribe("c:visible", () => {});
  invalidate(["collection"]);
  for (const run of jobs.splice(0)) run();
  assert.equal(calls.length, 0);

  authChanged("SIGNED_IN", { user: { id: "player" } });
  const request = jobs.shift()();
  assert.equal(calls.length, 1);
  assert.deepEqual([...calls[0].args.p_catalogue], ["visible"]);
  calls[0].resolve({ data: [] });
  await request;

  invalidate(["collection"]);
  authChanged("SIGNED_OUT", null);
  for (const run of jobs.splice(0)) run();
  assert.equal(calls.length, 1);
});

test("visible frames deduplicate, page and ignore responses from before a transfer", async () => {
  const { subscribe, jobs, calls, authChanged, invalidate } = setupPrestige();
  authChanged("INITIAL_SESSION", { user: { id: "player" } });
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

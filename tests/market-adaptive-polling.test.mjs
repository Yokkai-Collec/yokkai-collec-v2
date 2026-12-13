import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("market polling backs off, never overlaps and resumes after a hidden tab", async () => {
  const source = readFileSync(
    new URL("../lib/ui/visible-polling.ts", import.meta.url),
    "utf8"
  );
  const document = new EventTarget();
  const exports = {};
  let now = 0,
    timer,
    calls = 0,
    finish;
  vm.runInNewContext(
    ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020
      }
    }).outputText,
    {
      exports,
      document,
      Date: { now: () => now },
      window: {
        clearTimeout() {
          timer = undefined;
        },
        setTimeout(fn, delay) {
          timer = { fn, delay };
          return 1;
        }
      }
    }
  );
  const stop = exports.startMarketPolling(() => {
    calls++;
    return new Promise(resolve => {
      finish = resolve;
    });
  }, 15000);
  const complete = async () => {
    finish();
    await new Promise(r => setImmediate(r));
  };
  assert.equal(calls, 1);
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(calls, 1);
  await complete();
  assert.equal(timer.delay, 0);
  void timer.fn();
  await complete();
  assert.equal(timer.delay, 15000);
  now = 61000;
  void timer.fn();
  await complete();
  assert.equal(timer.delay, 60000);
  document.hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(timer, undefined);
  document.hidden = false;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(calls, 4);
  await complete();
  assert.equal(timer.delay, 15000);
  stop();
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(timer, undefined);
  assert.equal(calls, 4);
});

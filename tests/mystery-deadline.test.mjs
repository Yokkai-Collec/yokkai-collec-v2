import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import vm from "node:vm";
import ts from "typescript";

const code = ts.transpileModule(
  readFileSync(
    new URL("../lib/ui/visible-polling.ts", import.meta.url),
    "utf8"
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022
    }
  }
).outputText;

function tab(t) {
  const timers = t.mock.timers;
  timers.enable({ apis: ["Date", "setTimeout"], now: 1_800_000_000_000 });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    Date,
    document,
    window: { setTimeout, clearTimeout }
  });
  return {
    watch: exports.watchMysteryDeadline,
    after: ms => new Date(Date.now() + ms).toISOString(),
    hide(hidden) {
      document.hidden = hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    },
    async advance(ms) {
      timers.tick(ms);
      await setImmediate();
    }
  };
}

test("Mystery uses server time for entry, bidding and the zero-second wake-up on a fast or slow phone", async t => {
  const { watch, advance } = tab(t);
  const load = (file, require) => {
    const exports = {};
    const result = ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022
      }
    });
    vm.runInNewContext(result.outputText, { exports, Date, require });
    return exports;
  };
  const { presentAuction } = load("lib/ui/auction-presentation.ts");
  const { finalePhase } = load("lib/ui/mystery-v2-rules.ts");
  for (const skew of [120000, -120000]) {
    let remaining = 420;
    const iso = delay => new Date(Date.now() - skew + delay).toISOString();
    const auction = () => ({
      id: "round",
      status: "active",
      amount: 80,
      sellerId: null,
      buyerId: "other",
      isMystery: true,
      serverNow: iso(0),
      mysteryV2: {},
      endsAt: iso(remaining * 1000),
      history: [],
      card: null,
      hasBid: remaining < 300
    });
    const rpc = async name => ({
      data:
        name === "get_mystery_auction_event"
          ? { auction: auction() }
          : auction()
    });
    const { getAuction, getMysteryAuctionEvent } = load(
      "lib/data/market.ts",
      name => {
        if (name === "@/utils/supabase/client")
          return { createClient: () => ({ rpc }) };
        return {};
      }
    );
    const before = presentAuction(await getAuction("round"), "me");
    assert.equal(before.remainingSeconds, 420);
    assert.equal(finalePhase(before.remainingSeconds, false), "warning");
    remaining = 30;
    const last = presentAuction(await getAuction("round"), "me");
    assert.equal(last.status, "outbid");
    assert.equal(last.nextBid, 90);
    assert.equal(last.remainingSeconds, 30);
    const { auction: event } = await getMysteryAuctionEvent();
    assert.equal(event.mysteryV2.clockOffset, -skew);
    let calls = 0;
    watch(event.endsAt, async () => ++calls > 0, event.mysteryV2.clockOffset);
    await advance(29999);
    assert.equal(calls, 0);
    await advance(1);
    assert.equal(calls, 1);
  }
});

test("Mystery checks the deadline between polls, retries an unfinished settlement after one second and stops on success", async t => {
  const { watch, after, advance, hide } = tab(t);
  let calls = 0;
  watch(after(1250), async () => ++calls === 2);
  await advance(1249);
  assert.equal(calls, 0);
  await advance(1);
  assert.equal(calls, 1);
  await advance(999);
  assert.equal(calls, 1);
  await advance(1);
  assert.equal(calls, 2);
  hide(true);
  hide(false);
  await advance(60_000);
  assert.equal(calls, 2);
});

test("Mystery sudden death replaces the old deadline without triggering an early reveal", async t => {
  const { watch, after, advance } = tab(t);
  let calls = 0;
  const finish = async () => ++calls > 0;
  const stop = watch(after(1000), finish);
  await advance(900);
  stop();
  watch(after(60_000), finish);
  await advance(59_999);
  assert.equal(calls, 0);
  await advance(1);
  assert.equal(calls, 1);
});

test("Mystery resumes an overdue hidden tab immediately and recovers after a network error", async t => {
  const { watch, after, advance, hide } = tab(t);
  let calls = 0;
  watch(after(500), async () => {
    if (++calls === 1) throw new Error("offline");
    return true;
  });
  hide(true);
  await advance(10000);
  assert.equal(calls, 0);
  hide(false);
  await advance(1);
  assert.equal(calls, 1);
  await advance(998);
  assert.equal(calls, 1);
  await advance(60_000);
  assert.equal(calls, 2);
});

test("Mystery never overlaps deadline requests or retries a pending read after cleanup", async t => {
  const { watch, after, advance, hide } = tab(t);
  let calls = 0,
    release;
  const pending = new Promise(resolve => {
    release = resolve;
  });
  const stop = watch(after(100), () => {
    calls++;
    return pending;
  });
  await advance(100);
  hide(true);
  hide(false);
  await advance(5000);
  assert.equal(calls, 1);
  stop();
  release(false);
  await setImmediate();
  hide(true);
  hide(false);
  await advance(60_000);
  assert.equal(calls, 1);
});

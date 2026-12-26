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

const scheduled = Date.parse("2026-12-24T21:00:00+01:00");
const cutoff = scheduled - 300_000;

test("Mystery V2 warns at 20:50, locks at 20:55 and only shows sudden death after an extension", () => {
  const { finalePhase } = load("simulation.ts");
  assert.equal(finalePhase(601, false), "open");
  assert.equal(finalePhase(600, false), "warning");
  assert.equal(finalePhase(301, false), "warning");
  assert.equal(finalePhase(300, false), "locked");
  assert.equal(finalePhase(1, false), "locked");
  assert.equal(finalePhase(60, true), "sudden");
  assert.equal(finalePhase(1, true), "sudden");
  assert.equal(finalePhase(0, true), "ended");
  assert.equal(finalePhase(0, false), "ended");
});

test("Mystery V2 checks the first bid against the exact cutoff even with a stale countdown", () => {
  const { start, bid, me } = load("simulation.ts");
  const round = start("classic", 0, 600, scheduled - 600_000);
  const amount = round.bids[0].amount + 10;
  assert.equal(round.scheduledEndsAt, scheduled);
  assert.equal(round.closesAt, scheduled);
  const late = bid(round, amount, me, cutoff);
  assert.equal(late.joined, false);
  assert.equal(late.count, round.count);
  assert.deepEqual(late.bids, round.bids);

  const joined = bid(round, amount, me, cutoff - 1);
  assert.equal(joined.joined, true);
  assert.equal(joined.count, round.count + 1);
  const raised = bid(joined, amount + 10, round.bids[0].player, cutoff);
  const reply = bid(raised, amount + 20, me, scheduled - 60_000);
  assert.equal(reply.bids.length, round.bids.length + 3);
  assert.equal(reply.bids[0].player, me);
  assert.equal(reply.count, joined.count);
  assert.equal(reply.closesAt, scheduled);
});

test("Mystery V2 only restarts the clock for a valid challenge from a finalist", () => {
  const { start, bid, me } = load("simulation.ts");
  const round = start("premium", 0, 600, scheduled - 600_000);
  const [leader, other] = round.bids;
  const last = bid(round, leader.amount + 10, other.player, scheduled - 10_000);
  for (const [player, amount] of [
    [me, leader.amount + 20],
    [other.player, leader.amount + 19],
    [leader.player, leader.amount + 19],
    [leader.player, NaN]
  ]) {
    const rejected = bid(last, amount, player, scheduled + 30_000);
    assert.equal(rejected.closesAt, scheduled + 50_000);
    assert.equal(rejected.scheduledEndsAt, scheduled);
    assert.equal(rejected.count, round.count);
    assert.deepEqual(rejected.bids, last.bids);
  }
  const sameLeader = bid(
    last,
    leader.amount + 20,
    other.player,
    scheduled + 30_000
  );
  assert.equal(sameLeader.bids.length, last.bids.length + 1);
  assert.equal(sameLeader.bids[0].amount, leader.amount + 20);
  assert.equal(sameLeader.count, round.count);
  assert.equal(sameLeader.closesAt, last.closesAt);
  assert.equal(sameLeader.seconds, 20);
});

test("Mystery V2 resets to 60 seconds on a late change of leader and cannot reopen an expired auction", () => {
  const { start, bid, tick } = load("simulation.ts");
  const round = start("legendary", 0, 600, scheduled - 600_000);
  const [leader, other] = round.bids;
  const first = bid(
    round,
    leader.amount + 10,
    other.player,
    scheduled - 10_000
  );
  assert.equal(first.closesAt, scheduled + 50_000);
  assert.equal(first.seconds, 60);
  assert.equal(tick(first, scheduled).seconds, 50);
  const second = bid(
    first,
    leader.amount + 20,
    leader.player,
    scheduled + 30_000
  );
  assert.equal(second.closesAt, scheduled + 90_000);
  assert.equal(second.seconds, 60);
  assert.equal(second.scheduledEndsAt, scheduled);
  assert.equal(tick(second, second.closesAt - 1).seconds, 1);
  assert.equal(tick(second, second.closesAt).seconds, 0);
  for (const state of [round, second]) {
    const late = bid(state, leader.amount + 30, other.player, state.closesAt);
    assert.equal(late.closesAt, state.closesAt);
    assert.deepEqual(late.bids, state.bids);
  }
});

test("Mystery V2 simulator shortcuts preserve the spectator and finalist perspectives", () => {
  const { previewFinale, bid, me } = load("simulation.ts");
  const preview = (scene, verified = true) =>
    previewFinale(scene, "legendary", 19, verified, 75, scheduled);
  const offer = round =>
    bid(round, round.bids[0].amount + 10, me, scheduled + 1_000);
  assert.equal(offer(preview("warning")).joined, true);
  assert.equal(offer(preview("spectator")).joined, false);
  assert.equal(offer(preview("finalist")).bids[0].player, me);
  assert.equal(offer(preview("sudden", false)).joined, false);
  for (const round of [offer(preview("lastMinute")), preview("sudden")]) {
    assert.equal(round.count, 75);
    assert.equal(round.joined, true);
    assert.ok(round.closesAt > round.scheduledEndsAt);
    assert.equal(round.seconds, 60);
  }
});

test("The high-bid preview shows a PRO leader at 100,000 Karas without changing the normal demo", () => {
  const { previewFinale, demoBidder, start, balance } = load("simulation.ts");
  const round = previewFinale("highBid", "legendary", 19, true, 29, scheduled);
  const leader = round.bids[0];
  assert.equal(leader.amount, 100_000);
  assert.equal(demoBidder(leader.player).name, "Termistorm");
  assert.ok(demoBidder(leader.player).proMonths > 0);
  assert.ok(round.joined && balance < leader.amount + 10);
  assert.equal(start().bids[0].amount, 1250);
});

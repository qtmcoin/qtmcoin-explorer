import { test } from "node:test";
import assert from "node:assert/strict";
import { eventField, rewardFromRecords, withTimeout } from "../src/indexer.js";

// Minimal stand-ins for @polkadot event records: positional data with optional named getters.
function record(section: string, method: string, data: unknown[], names?: string[]) {
  const d: any = [...data];
  names?.forEach((n, i) => (d[n] = data[i]));
  return { event: { section, method, data: d }, phase: { isApplyExtrinsic: false } };
}

test("eventField prefers metadata names", () => {
  const data: any = ["a", "b"];
  data.minerReward = "named";
  assert.equal(eventField(data, "minerReward", 0, 2), "named");
});

test("eventField falls back to position only on the expected arity", () => {
  assert.equal(eventField(["x", "y", "z"], "amount", 2, 3), "z");
  assert.equal(eventField(["x", "y"], "amount", 2, 3), null, "wrong arity -> null, never a guess");
  assert.equal(eventField(["w", "x", "y", "z"], "amount", 2, 3), null);
});

test("rewardFromRecords reads the BlockRewardMinted event", () => {
  const recs = [
    record("balances", "Deposit", ["acc", "4750"]),
    record("blockReward", "BlockRewardMinted", [72, "alice", "4750000000000", "250000000000"], [
      "blockNumber",
      "author",
      "minerReward",
      "devReward",
    ]),
  ];
  assert.deepEqual(rewardFromRecords(recs), { author: "alice", miner: "4750000000000", dev: "250000000000" });
});

test("rewardFromRecords: no event or a malformed one -> null", () => {
  assert.equal(rewardFromRecords([record("balances", "Transfer", ["a", "b", "1"])]), null);
  assert.equal(rewardFromRecords([record("blockReward", "BlockRewardMinted", [1, "a", "5"])]), null);
});

test("withTimeout resolves, rejects, and times out", async () => {
  assert.equal(await withTimeout(Promise.resolve(1), 100, "t"), 1);
  await assert.rejects(withTimeout(Promise.reject(new Error("boom")), 100, "t"), /boom/);
  await assert.rejects(withTimeout(new Promise(() => {}), 20, "connect timed out"), /connect timed out/);
});

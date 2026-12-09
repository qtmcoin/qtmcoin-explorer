import { test } from "node:test";
import assert from "node:assert/strict";
import { formatBalance, formatDuration, formatNumber, formatSI, relativeTime, setTokenInfo, shortHash, tokenSymbol } from "../src/lib/format";
import { toJson } from "../src/lib/download";
import { routes } from "../src/lib/routes";

test("formatBalance uses 12 decimals by default", () => {
  setTokenInfo(null, null);
  assert.equal(formatBalance(41_000_000_000_000n), "41 QTC");
  assert.equal(formatBalance("4750000000000"), "4.75 QTC");
  assert.equal(formatBalance("108157147", 6), "0.000108 QTC");
  assert.equal(formatBalance(0n), "0 QTC");
  assert.equal(formatBalance(1_234_567_890_000_000n, 2), "1,234.56 QTC");
  assert.equal(formatBalance(-5_000_000_000_000n), "-5 QTC");
  assert.equal(formatBalance(1n), "<0.0001 QTC", "a non-zero amount never shows as 0");
  assert.equal(formatBalance(-1n), ">-0.0001 QTC");
  assert.equal(formatBalance(1n, 12), "0.000000000001 QTC", "full precision shows it exactly");
  assert.equal(formatBalance(5_000_000_000_000n, 4, false), "5");
});

test("token info from chain properties overrides the fallback", () => {
  setTokenInfo(18, "QTM");
  assert.equal(tokenSymbol(), "QTM");
  assert.equal(formatBalance(10n ** 18n), "1 QTM");
  setTokenInfo(null, null);
  assert.equal(tokenSymbol(), "QTC");
});

test("formatSI keeps integers exact and abbreviates large values", () => {
  assert.equal(formatSI(0), "0");
  assert.equal(formatSI(1), "1");
  assert.equal(formatSI(60), "60");
  assert.equal(formatSI(1_000_000), "1M");
  assert.equal(formatSI(1_234_567), "1.23M");
  assert.equal(formatSI(2.5), "2.50");
  assert.equal(formatSI(Infinity), "—");
});

test("shortHash", () => {
  assert.equal(shortHash("0x1234"), "0x1234");
  assert.equal(shortHash("0x" + "a".repeat(64)), "0xaaaaaaaa…aaaaaa");
});

test("relativeTime and formatDuration", () => {
  const now = 1_000_000_000_000;
  assert.equal(relativeTime(null), "—");
  assert.equal(relativeTime(now - 5_000, now), "5s ago");
  assert.equal(relativeTime(now - 120_000, now), "2m ago");
  assert.equal(relativeTime(now - 7_200_000, now), "2h ago");
  assert.equal(relativeTime(now + 10_000, now), "0s ago", "clock skew never shows negative");
  assert.equal(formatDuration(15), "15.0s");
  assert.equal(formatDuration(88), "1m 28s");
  assert.equal(formatDuration(NaN), "—");
});

test("formatNumber", () => {
  assert.equal(formatNumber(4199944), "4,199,944");
});

test("toJson serializes BigInt", () => {
  assert.equal(toJson({ a: 41_000_000_000_000n }), '{\n  "a": "41000000000000"\n}');
});

test("routes build static-export friendly URLs", () => {
  assert.equal(routes.block(72), "/block?id=72");
  assert.equal(routes.extrinsic("72-1"), "/extrinsic?id=72-1");
  assert.equal(routes.address("5Grw"), "/address?id=5Grw");
  assert.equal(routes.miner("a b"), "/miner?id=a%20b");
});

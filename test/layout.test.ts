import { test } from "node:test";
import assert from "node:assert/strict";
import {
  assembleLayout,
  compactByteLength,
  decodeCompact,
  describeVersionByte,
  fromHex,
  toHex,
} from "../src/lib/layout";

// A real 147-byte signed transfer from a QTMCoin dev chain (block #72):
// Bob -> Alice, balances.transfer_keep_alive, 41 QTC.
const TRANSFER_41 =
  "0x450284008eaf04151687736326c9fea17e25fc5287613693c912909cb226aa4794f26a48015273fe495347946f5449ef8c1b9143de1ed7a559ede4315474f76f6041dc313e0cc10e0ed6366a0a153cb6a5b84ca691c701f5b578c157b0f03a9789b025a48653000000020300d43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d0b00906f0e4a25";

test("hex round-trips and rejects garbage", () => {
  const bytes = fromHex(TRANSFER_41);
  assert.equal(bytes.length, 147);
  assert.equal(toHex(bytes), TRANSFER_41);
  assert.throws(() => fromHex("0xabc"));
  assert.throws(() => fromHex("0xzz"));
});

test("compact integers: all four SCALE modes", () => {
  const cases: [string, bigint, number][] = [
    ["0x00", 0n, 1],
    ["0xfc", 63n, 1], // single-byte mode max
    ["0x0101", 64n, 2], // two-byte mode
    ["0xfdff", 16383n, 2],
    ["0x02000100", 16384n, 4], // four-byte mode
    ["0x0b00906f0e4a25", 41_000_000_000_000n, 7], // big-integer mode (41 QTC from the real tx)
  ];
  for (const [hex, value, len] of cases) {
    const b = fromHex(hex);
    assert.equal(compactByteLength(b), len, hex);
    assert.equal(decodeCompact(b), value, hex);
  }
  // The real transaction's length prefix says 145 bytes follow.
  assert.equal(decodeCompact(fromHex(TRANSFER_41)), 145n);
});

test("decodeCompact rejects truncated input", () => {
  assert.throws(() => decodeCompact(fromHex("0x0b0090")));
});

test("describeVersionByte", () => {
  assert.equal(describeVersionByte(0x84), "signed, extrinsic format v4");
  assert.equal(describeVersionByte(0x04), "unsigned, extrinsic format v4");
});

test("assembleLayout splits the real transfer into exact fields", () => {
  const raw = fromHex(TRANSFER_41);
  const at = (from: number, to: number) => raw.slice(from, to);
  const layout = assembleLayout(raw, [
    { label: "length prefix", bytes: at(0, 2) },
    { label: "version", bytes: at(2, 3) },
    { label: "signer type", bytes: at(3, 4) },
    { label: "signer", bytes: at(4, 36) },
    { label: "signature type", bytes: at(36, 37) },
    { label: "signature", bytes: at(37, 101) },
    { label: "era", bytes: at(101, 103) },
    { label: "nonce", bytes: at(103, 104) },
    { label: "tip", bytes: at(104, 105) },
    { label: "pallet index", bytes: at(105, 106) },
    { label: "call index", bytes: at(106, 107) },
    { label: "dest", bytes: at(107, 140) },
    { label: "value", bytes: at(140, 147) },
  ]);
  assert.ok(layout, "layout must be exact");
  assert.equal(layout!.length, 13);
  assert.equal(layout!.reduce((n, s) => n + s.length, 0), 147);
  const byLabel = Object.fromEntries(layout!.map((s) => [s.label, s]));
  assert.equal(byLabel["version"].hex, "0x84");
  assert.equal(byLabel["signature type"].hex, "0x01"); // Sr25519
  assert.equal(byLabel["pallet index"].hex, "0x02"); // Balances
  assert.equal(byLabel["call index"].hex, "0x03"); // transfer_keep_alive
  assert.equal(byLabel["value"].offset, 140);
  assert.equal(decodeCompact(fromHex(byLabel["value"].hex)), 41_000_000_000_000n);
});

test("assembleLayout refuses anything inexact", () => {
  const raw = fromHex("0x01020304");
  assert.equal(assembleLayout(raw, [{ label: "a", bytes: fromHex("0x0102") }]), null, "too short");
  assert.equal(assembleLayout(raw, [{ label: "a", bytes: fromHex("0x0102030405") }]), null, "too long");
  assert.equal(assembleLayout(raw, [{ label: "a", bytes: fromHex("0x01020399") }]), null, "wrong byte");
  assert.deepEqual(
    assembleLayout(raw, [
      { label: "a", bytes: fromHex("0x0102") },
      { label: "b", bytes: fromHex("0x0304"), note: "n" },
    ]),
    [
      { label: "a", offset: 0, length: 2, hex: "0x0102", note: undefined },
      { label: "b", offset: 2, length: 2, hex: "0x0304", note: "n" },
    ]
  );
});

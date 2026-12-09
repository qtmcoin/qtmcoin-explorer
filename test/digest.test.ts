import { test } from "node:test";
import assert from "node:assert/strict";
import { TypeRegistry } from "@polkadot/types";
import { encodeAddress } from "@polkadot/util-crypto";
import { decodeDigest } from "../src/lib/api";

const registry = new TypeRegistry();
const hex = (b: Uint8Array) => "0x" + Buffer.from(b).toString("hex");
 
const logs = (items: unknown[]) => (registry.createType("Digest", { logs: items }) as any).logs;

// Real PoW seal from block #72 of a dev chain: SCALE Seal { nonce: u64 LE, work: H256 }.
const REAL_SEAL = "0xff8f0be42c7a415600000d88ce5a1335edaf57d9e384994d01ac13223aa0e25ddebb1b5dc05ec419";

test("decodes the real PoW seal from block #72", () => {
  const { seal, author } = decodeDigest(logs([{ Seal: ["pow_", REAL_SEAL] }]), 42);
  assert.ok(seal);
  // nonce = first 8 bytes, little-endian
  assert.equal(seal!.nonce, Buffer.from(REAL_SEAL.slice(2, 18), "hex").readBigUInt64LE().toString());
  assert.equal(seal!.work, "0x" + REAL_SEAL.slice(18));
  assert.equal(author, null, "no pre-runtime digest -> no miner recorded");
});

test("decodes the miner from a pow_ pre-runtime digest", () => {
  const account = new Uint8Array(32).fill(7);
  const { author } = decodeDigest(logs([{ PreRuntime: ["pow_", hex(account)] }, { Seal: ["pow_", REAL_SEAL] }]), 42);
  assert.equal(author, encodeAddress(account, 42));
});

test("ignores other consensus engines and malformed data", () => {
  const result = decodeDigest(
    logs([
      { Seal: ["aura", hex(new Uint8Array(64))] },
      { PreRuntime: ["pow_", hex(new Uint8Array(31))] }, // wrong length for an AccountId
      { Seal: ["pow_", hex(new Uint8Array(10))] }, // too short for nonce + work
    ]),
    42
  );
  assert.deepEqual(result, { seal: null, author: null });
});

test("empty digest", () => {
  assert.deepEqual(decodeDigest(logs([]), 42), { seal: null, author: null });
});

// Integration tests against a running node. Skipped when no node is reachable,
// so CI stays green; run locally with a node on QTM_RPC (default ws://127.0.0.1:9944).

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { ApiPromise, WsProvider } from "@polkadot/api";
import { disconnect, extrinsicLayout, getBlock, getLatestBlocks } from "../src/lib/api";
import { decodeCompact, fromHex } from "../src/lib/layout";

const RPC = process.env.QTM_RPC || "ws://127.0.0.1:9944";
let api: ApiPromise | null = null;

async function reachable(): Promise<boolean> {
  // Plain WebSocket probe: a WsProvider that fails to connect can keep retrying
  // and hold the process open, so don't use one just to check reachability.
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        /* ignore */
      }
      resolve(ok);
    };
    const ws = new WebSocket(RPC);
    const timer = setTimeout(() => finish(false), 2000);
    ws.onopen = () => finish(true);
    ws.onerror = () => finish(false);
  });
}

let live = false;
before(async () => {
  live = await reachable();
  if (live) api = await ApiPromise.create({ provider: new WsProvider(RPC), noInitWarn: true });
});

 
function skipIfOffline(t: any): boolean {
  if (live) return false;
  t.skip(`no node at ${RPC}`);
  return true;
}
after(async () => {
  await api?.disconnect();
  if (live) disconnect(RPC);
});

/** Newest block (within the last `depth`) that contains a signed extrinsic. */
async function findSignedBlock(depth = 2000): Promise<number | null> {
  const head = (await api!.rpc.chain.getHeader()).number.toNumber();
  for (let n = head; n > Math.max(0, head - depth); n--) {
    const { block } = await api!.rpc.chain.getBlock(await api!.rpc.chain.getBlockHash(n));
    if (block.extrinsics.some((x) => x.isSigned)) return n;
  }
  return null;
}

test("every extrinsic in recent blocks has an exact byte layout", async (t) => {
  if (skipIfOffline(t)) return;
  const head = (await api!.rpc.chain.getHeader()).number.toNumber();
  for (let n = Math.max(1, head - 20); n <= head; n++) {
    const { block } = await api!.rpc.chain.getBlock(await api!.rpc.chain.getBlockHash(n));
    for (const ext of block.extrinsics) {
      const layout = extrinsicLayout(ext);
      assert.ok(layout, `block ${n}: layout for ${ext.method.section}.${ext.method.method}`);
      assert.equal(layout!.reduce((s, x) => s + x.length, 0), ext.encodedLength);
    }
  }
});

test("signed transfer: layout, amounts and events agree with the chain", async (t) => {
  if (skipIfOffline(t)) return;
  const n = await findSignedBlock();
  if (n === null) return t.skip("no signed extrinsic in recent blocks");
  const data = await getBlock(RPC, String(n));
  assert.ok(data);
  const signed = data!.extrinsics.find((e) => e.signer);
  assert.ok(signed);

  // Layout covers every byte and the length prefix is truthful.
  const raw = fromHex(signed!.rawHex);
  assert.ok(signed!.layout, "signed extrinsic layout must be exact");
  assert.equal(decodeCompact(raw), BigInt(raw.length - signed!.layout![0].length));

  // Transfers shown == balances.Transfer events read independently.
  const hash = await api!.rpc.chain.getBlockHash(n);
   
  const events = (await (await api!.at(hash)).query.system.events()) as any;
  let chainTotal = 0n;
  for (const r of events) if (r.event.section === "balances" && r.event.method === "Transfer") chainTotal += BigInt(r.event.data[2].toString());
  const shownTotal = data!.extrinsics.flatMap((e) => e.transfers).reduce((s, x) => s + BigInt(x.amount), 0n);
  assert.equal(shownTotal, chainTotal);

  // Block event list is complete.
  assert.equal(data!.events.length, events.length);
});

test("block reward shown == BlockRewardMinted event", async (t) => {
  if (skipIfOffline(t)) return;
  const head = (await api!.rpc.chain.getHeader()).number.toNumber();
  for (let n = Math.max(1, head - 10); n <= head; n++) {
    const data = await getBlock(RPC, String(n));
     
  const events = (await (await api!.at(await api!.rpc.chain.getBlockHash(n))).query.system.events()) as any;
    const ev = events.find((r: any) => r.event.section === "blockReward" && r.event.method === "BlockRewardMinted");
    if (!ev) {
      assert.equal(data!.reward, null, `block ${n}: no event -> no reward shown`);
      continue;
    }
    assert.equal(data!.reward!.miner, ev.event.data[2].toString());
    assert.equal(data!.reward!.dev, ev.event.data[3].toString());
  }
});

test("dashboard rows match the chain", async (t) => {
  if (skipIfOffline(t)) return;
  const rows = await getLatestBlocks(RPC, 10);
  for (const b of rows) {
    const hash = await api!.rpc.chain.getBlockHash(b.number);
    assert.equal(b.hash, hash.toHex());
    if (!b.activity) continue;
     
  const events = (await (await api!.at(hash)).query.system.events()) as any;
    const transfers = events.filter((r: any) => r.event.section === "balances" && r.event.method === "Transfer");
    assert.equal(b.activity.transferCount, transfers.length, `block ${b.number}`);
  }
});

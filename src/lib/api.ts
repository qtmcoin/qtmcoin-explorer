// Direct node access over Substrate WebSocket RPC.
//
// Everything here works with no indexer. History-dependent features live in
// ./indexer.ts and are used only when the active network has an indexer.

import { ApiPromise, WsProvider } from "@polkadot/api";
import type { SignedBlock } from "@polkadot/types/interfaces";
import { decodeAddress, encodeAddress } from "@polkadot/util-crypto";
import { u8aToHex } from "@polkadot/util";
import { setTokenInfo } from "./format";

interface Conn {
  api: Promise<ApiPromise>;
  provider: WsProvider;
}

const conns = new Map<string, Conn>();

function connect(rpcUrl: string): Conn {
  const existing = conns.get(rpcUrl);
  if (existing) return existing;
  // autoConnectMs = 2500: reconnect in the background if the node restarts.
  const provider = new WsProvider(rpcUrl, 2500);
  const api = ApiPromise.create({ provider, throwOnConnect: true, noInitWarn: true }).then((a) => {
    const props = a.registry.getChainProperties();
    const decimals = props?.tokenDecimals.isSome ? props.tokenDecimals.unwrap()[0]?.toNumber() : null;
    const symbol = props?.tokenSymbol.isSome ? props.tokenSymbol.unwrap()[0]?.toString() : null;
    setTokenInfo(decimals ?? null, symbol ?? null);
    return a;
  });
  const conn = { api, provider };
  conns.set(rpcUrl, conn);
  api.catch(() => {
    // Forget failed connections so the next call retries from scratch.
    conns.delete(rpcUrl);
    provider.disconnect().catch(() => {});
  });
  return conn;
}

export async function getApi(rpcUrl: string): Promise<ApiPromise> {
  return connect(rpcUrl).api;
}

/** Drop a connection (used when the user switches networks). */
export function disconnect(rpcUrl: string) {
  const c = conns.get(rpcUrl);
  if (!c) return;
  conns.delete(rpcUrl);
  c.api.then((a) => a.disconnect()).catch(() => {});
}

// ----- Types -----

export interface PowSeal {
  nonce: string; // u64 as decimal string
  work: string; // H256 hex
}

export interface BlockSummary {
  number: number;
  hash: string;
  parentHash: string;
  stateRoot: string;
  extrinsicsRoot: string;
  timestamp: number | null;
  extrinsicCount: number;
  seal: PowSeal | null;
  author: string | null;
  /** Read from the block's events (only when fetched with events). */
  activity?: BlockActivity;
}

export interface BlockActivity {
  reward: BlockRewardInfo | null;
  transferCount: number;
  transferTotal: string; // raw sum of balances.Transfer amounts
}

export interface SignatureInfo {
  scheme: string; // e.g. "SLH-DSA-SHA2-128s (SPHINCS+)", "Sr25519"
  bytes: number;
  postQuantum: boolean;
  hex: string;
}

export interface ExtrinsicInfo {
  index: number;
  hash: string;
  section: string;
  method: string;
  args: unknown[];
  signer: string | null;
  signature: SignatureInfo | null;
  nonce: number | null;
  tip: string | null;
  fee: string | null;
  /** balances.Transfer events emitted by this extrinsic (raw amounts). */
  transfers: { from: string; to: string; amount: string }[];
  success: boolean;
  error: string | null;
  events: { section: string; method: string; data: unknown }[];
}

// ----- Digest decoding -----

const POW_ENGINE = "pow_";
const SPHINCS_SIG_LEN = 7856;

/**
 * Decode the PoW seal (`Seal { nonce: u64, work: H256 }`, SCALE = 8 + 32 bytes)
 * and the optional author pre-runtime digest (32-byte AccountId) from a header.
 */
export function decodeDigest(
  logs: SignedBlock["block"]["header"]["digest"]["logs"],
  ss58: number
): { seal: PowSeal | null; author: string | null } {
  let seal: PowSeal | null = null;
  let author: string | null = null;
  for (const log of logs) {
    if (log.isSeal) {
      const [engine, data] = log.asSeal;
      if (engine.toUtf8() !== POW_ENGINE) continue;
      const bytes = data.toU8a(true);
      if (bytes.length >= 40) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, 8);
        seal = { nonce: view.getBigUint64(0, true).toString(), work: u8aToHex(bytes.slice(8, 40)) };
      }
    } else if (log.isPreRuntime) {
      const [engine, data] = log.asPreRuntime;
      if (engine.toUtf8() !== POW_ENGINE) continue;
      const bytes = data.toU8a(true);
      if (bytes.length === 32) author = encodeAddress(bytes, ss58);
    }
  }
  return { seal, author };
}

function ss58Of(api: ApiPromise): number {
  return api.registry.chainSS58 ?? 42;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function signatureInfo(ext: any): SignatureInfo | null {
  if (!ext.isSigned) return null;
  // `ext.signature` is already unwrapped (e.g. H512); the enum carrying the
  // scheme name (Ed25519/Sr25519/Ecdsa/…) is `inner.signature.multiSignature`.
  const multi = ext.inner?.signature?.multiSignature;
  const variant: string | null = multi && typeof multi.type === "string" ? multi.type : null;
  const sig = ext.signature;
  const raw: Uint8Array = (variant ? multi.value : sig).toU8a(true);
  const isSphincs = raw.length === SPHINCS_SIG_LEN || /sphincs|slh/i.test(variant ?? "");
  return {
    scheme: isSphincs ? "SLH-DSA-SHA2-128s (SPHINCS+)" : variant ?? `${sig.toRawType?.() ?? "Unknown"}`,
    bytes: raw.length,
    postQuantum: isSphincs,
    hex: u8aToHex(raw),
  };
}

function timestampOf(block: SignedBlock["block"]): number | null {
  for (const ext of block.extrinsics) {
    if (ext.method.section === "timestamp" && ext.method.method === "set") {
      return Number(ext.method.args[0].toString());
    }
  }
  return null;
}

function summarize(api: ApiPromise, signed: SignedBlock, hash: string): BlockSummary {
  const { header } = signed.block;
  const { seal, author } = decodeDigest(header.digest.logs, ss58Of(api));
  return {
    number: header.number.toNumber(),
    hash,
    parentHash: header.parentHash.toHex(),
    stateRoot: header.stateRoot.toHex(),
    extrinsicsRoot: header.extrinsicsRoot.toHex(),
    timestamp: timestampOf(signed.block),
    extrinsicCount: signed.block.extrinsics.length,
    seal,
    author,
  };
}

// ----- Queries -----

async function blockAt(api: ApiPromise, n: number, withEvents = false): Promise<BlockSummary> {
  const hash = await api.rpc.chain.getBlockHash(n);
  const [signed, events] = await Promise.all([
    api.rpc.chain.getBlock(hash),
    withEvents ? api.at(hash).then((a) => a.query.system.events()) : Promise.resolve(null),
  ]);
  const summary = summarize(api, signed, hash.toHex());
  if (events) {
    let count = 0;
    let total = 0n;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (events as any).forEach((r: any) => {
      if (r.event.section === "balances" && r.event.method === "Transfer") {
        count++;
        total += BigInt(r.event.data[2].toString());
      }
    });
    summary.activity = { reward: rewardFromEvents(events), transferCount: count, transferTotal: total.toString() };
  }
  return summary;
}

/** Blocks [from, to] inclusive, newest first, fetched in parallel chunks. */
export async function getBlockRange(rpcUrl: string, from: number, to: number, withEvents = false): Promise<BlockSummary[]> {
  const api = await getApi(rpcUrl);
  const nums: number[] = [];
  for (let i = to; i >= Math.max(0, from); i--) nums.push(i);
  const out: BlockSummary[] = [];
  for (let i = 0; i < nums.length; i += 25) {
    out.push(...(await Promise.all(nums.slice(i, i + 25).map((n) => blockAt(api, n, withEvents)))));
  }
  return out;
}

export async function getLatestBlocks(rpcUrl: string, count: number): Promise<BlockSummary[]> {
  const api = await getApi(rpcUrl);
  const head = (await api.rpc.chain.getHeader()).number.toNumber();
  return getBlockRange(rpcUrl, head - count + 1, head, true);
}

export interface RecentTransfer {
  block: number;
  extrinsicIndex: number | null;
  from: string;
  to: string;
  amount: string;
  timestamp: number | null;
}

/**
 * balances.Transfer events from the last `depth` blocks, newest first.
 * Works without an indexer by reading events straight from the node.
 */
export async function getRecentTransfers(rpcUrl: string, depth: number, limit = 20): Promise<RecentTransfer[]> {
  const api = await getApi(rpcUrl);
  const head = (await api.rpc.chain.getHeader()).number.toNumber();
  const nums: number[] = [];
  for (let n = head; n >= Math.max(1, head - depth + 1); n--) nums.push(n);
  const out: RecentTransfer[] = [];
  for (let i = 0; i < nums.length && out.length < limit; i += 25) {
    const chunk = await Promise.all(
      nums.slice(i, i + 25).map(async (n) => {
        const hash = await api.rpc.chain.getBlockHash(n);
        const apiAt = await api.at(hash);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const [events, now] = (await Promise.all([apiAt.query.system.events(), apiAt.query.timestamp.now()])) as any[];
        const found: RecentTransfer[] = [];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        events.forEach((r: any) => {
          if (r.event.section !== "balances" || r.event.method !== "Transfer") return;
          const [from, to, amount] = r.event.data;
          found.push({
            block: n,
            extrinsicIndex: r.phase.isApplyExtrinsic ? r.phase.asApplyExtrinsic.toNumber() : null,
            from: from.toString(),
            to: to.toString(),
            amount: amount.toString(),
            timestamp: Number(now.toString()) || null,
          });
        });
        return found;
      })
    );
    for (const f of chunk) out.push(...f);
  }
  return out.slice(0, limit);
}

export interface BlockRewardInfo {
  author: string;
  miner: string; // raw amount paid to the miner
  dev: string; // raw amount paid to the dev fund
}

/** Parse the runtime's blockReward.BlockRewardMinted event, if this block minted one. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rewardFromEvents(events: any): BlockRewardInfo | null {
  for (const r of events) {
    if (r.event.section === "blockReward" && r.event.method === "BlockRewardMinted") {
      const [, author, miner, dev] = r.event.data; // (block_number, author, miner_reward, dev_reward)
      return { author: author.toString(), miner: miner.toString(), dev: dev.toString() };
    }
  }
  return null;
}

/** Actual reward minted in the best block (null if the chain mints none). */
export async function getLatestReward(rpcUrl: string): Promise<{ block: number; reward: BlockRewardInfo | null }> {
  const api = await getApi(rpcUrl);
  const header = await api.rpc.chain.getHeader();
  const events = await (await api.at(header.hash)).query.system.events();
  return { block: header.number.toNumber(), reward: rewardFromEvents(events) };
}

export async function getBlock(
  rpcUrl: string,
  hashOrNumber: string
): Promise<{ block: BlockSummary; extrinsics: ExtrinsicInfo[]; canonical: boolean; reward: BlockRewardInfo | null } | null> {
  const api = await getApi(rpcUrl);

  let hash: string;
  if (/^0x[0-9a-fA-F]{64}$/.test(hashOrNumber)) {
    hash = hashOrNumber;
  } else if (/^\d+$/.test(hashOrNumber)) {
    const h = await api.rpc.chain.getBlockHash(Number(hashOrNumber));
    if (h.isEmpty) return null;
    hash = h.toHex();
  } else {
    return null;
  }

  try {
    const signed = await api.rpc.chain.getBlock(hash);
    const block = summarize(api, signed, hash);
    const apiAt = await api.at(hash);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const events = (await apiAt.query.system.events()) as any;

    const extrinsics: ExtrinsicInfo[] = signed.block.extrinsics.map((ext, idx) => {
      let success = true;
      let error: string | null = null;
      let fee: string | null = null;
      const transfers: ExtrinsicInfo["transfers"] = [];
      const evs: ExtrinsicInfo["events"] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      events.forEach((record: any) => {
        const { event, phase } = record;
        if (!(phase.isApplyExtrinsic && phase.asApplyExtrinsic.eq(idx))) return;
        evs.push({ section: event.section, method: event.method, data: event.data.toHuman() });
        if (event.section === "transactionPayment" && event.method === "TransactionFeePaid") {
          fee = event.data[1].toString(); // (who, actual_fee, tip)
        }
        if (event.section === "balances" && event.method === "Transfer") {
          transfers.push({ from: event.data[0].toString(), to: event.data[1].toString(), amount: event.data[2].toString() });
        }
        if (api.events.system.ExtrinsicFailed.is(event)) {
          success = false;
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const dispatchError = event.data[0] as any;
          if (dispatchError.isModule) {
            const meta = api.registry.findMetaError(dispatchError.asModule);
            error = `${meta.section}.${meta.name}`;
          } else {
            error = dispatchError.toString();
          }
        }
      });
      return {
        index: idx,
        hash: ext.hash.toHex(),
        section: ext.method.section,
        method: ext.method.method,
        args: ext.method.args.map((a) => a.toHuman()),
        signer: ext.isSigned ? ext.signer.toString() : null,
        signature: signatureInfo(ext),
        nonce: ext.isSigned ? ext.nonce.toNumber() : null,
        tip: ext.isSigned ? ext.tip.toString() : null,
        fee,
        transfers,
        success,
        error,
        events: evs,
      };
    });

    // Best-effort canonical check: the block at this height on the best chain.
    const canonical = await api.rpc.chain.getBlockHash(block.number);
    return { block, extrinsics, canonical: canonical.toHex() === hash, reward: rewardFromEvents(events) };
  } catch {
    return null;
  }
}

export async function getAccountInfo(rpcUrl: string, address: string) {
  const api = await getApi(rpcUrl);
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const account = (await api.query.system.account(address)) as any;
    const data = account.data;
    return {
      address: encodeAddress(decodeAddress(address), ss58Of(api)),
      nonce: account.nonce.toNumber() as number,
      free: data.free.toString() as string,
      reserved: data.reserved.toString() as string,
      frozen: (data.frozen ?? data.miscFrozen)?.toString() || "0",
    };
  } catch {
    return null;
  }
}

export async function getChainInfo(rpcUrl: string) {
  const api = await getApi(rpcUrl);
  const [chain, name, version, header, health, issuance] = await Promise.all([
    api.rpc.system.chain(),
    api.rpc.system.name(),
    api.rpc.system.version(),
    api.rpc.chain.getHeader(),
    api.rpc.system.health(),
    api.query.balances.totalIssuance(),
  ]);
  return {
    chain: chain.toString(),
    nodeName: name.toString(),
    nodeVersion: version.toString(),
    specVersion: api.runtimeVersion.specVersion.toNumber(),
    bestBlock: header.number.toNumber(),
    peers: health.peers.toNumber(),
    isSyncing: health.isSyncing.isTrue,
    totalIssuance: issuance.toString(),
  };
}

/** Current work from the node's `mining_getWork` RPC. Null if the node is not mining. */
export async function getMiningWork(rpcUrl: string): Promise<{ preHash: string; difficulty: bigint } | null> {
  const { provider } = connect(rpcUrl);
  await getApi(rpcUrl);
  try {
    const res = (await provider.send("mining_getWork", [])) as { pre_hash: string; difficulty: string };
    return { preHash: res.pre_hash, difficulty: BigInt(res.difficulty) };
  } catch {
    return null;
  }
}

/** Is this string a valid SS58 / hex account address? */
export function isAddress(s: string): boolean {
  try {
    decodeAddress(s);
    return true;
  } catch {
    return false;
  }
}

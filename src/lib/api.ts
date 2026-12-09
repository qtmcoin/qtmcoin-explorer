// Direct node access over Substrate WebSocket RPC.
//
// Everything here works with no indexer. History-dependent features live in
// ./indexer.ts and are used only when the active network has an indexer.

import { ApiPromise, WsProvider } from "@polkadot/api";
import type { SignedBlock } from "@polkadot/types/interfaces";
import { decodeAddress, encodeAddress } from "@polkadot/util-crypto";
import { u8aToHex } from "@polkadot/util";
import { setTokenInfo } from "./format";
import { assembleLayout, describeVersionByte, type LayoutSegment, type RawPart } from "./layout";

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

  // The endpoint may come back running a different chain spec (new genesis).
  // After a reconnect, compare genesis hashes and drop the stale connection so
  // the next poll starts clean. (Block data is keyed by block hash, so a reset
  // dev chain with the same genesis can never show stale cached events.)
  let connects = 0;
  provider.on("connected", () => {
    if (++connects === 1) return; // initial connect
    Promise.all([api, provider.send("chain_getBlockHash", [0])])
      .then(([a, genesis]) => {
        if (genesis !== a.genesisHash.toHex()) {
          eventCache.clear();
          disconnect(rpcUrl);
        }
      })
      .catch(() => {});
  });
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
  /** SCALE-encoded extrinsic as stored in the block body. */
  rawHex: string;
  /** Exact byte-by-byte breakdown, or null if it could not be reconstructed exactly. */
  layout: LayoutSegment[] | null;
}

export interface BlockEvent {
  index: number;
  /** "ApplyExtrinsic" (caused by an extrinsic), "Finalization" or "Initialization". */
  phase: string;
  extrinsicIndex: number | null;
  section: string;
  method: string;
  data: unknown;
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

/**
 * Split an extrinsic into its encoded parts. Two attempts: a fine-grained split
 * (era / nonce / tip), then a coarser one (whole signature payload) for runtimes
 * with other transaction extensions. assembleLayout() rejects anything inexact.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function extrinsicLayout(ext: any): LayoutSegment[] | null {
  try {
    const raw: Uint8Array = ext.toU8a();
    const lenBytes = raw[0] & 0b11; // compact mode of the length prefix
    const prefixLen = lenBytes === 0 ? 1 : lenBytes === 1 ? 2 : lenBytes === 2 ? 4 : 1 + (raw[0] >> 2) + 4;
    const head: RawPart[] = [
      { label: "length prefix", bytes: raw.slice(0, prefixLen), note: `compact: ${raw.length - prefixLen} bytes follow` },
      { label: "version", bytes: raw.slice(prefixLen, prefixLen + 1), note: describeVersionByte(raw[prefixLen]) },
    ];

    const method = ext.method;
    const callIndex: Uint8Array = method.callIndex;
    const argNames = Object.keys(method.argsDef ?? {});
    const call: RawPart[] = [
      { label: "pallet index", bytes: callIndex.slice(0, 1), note: method.section },
      { label: "call index", bytes: callIndex.slice(1, 2), note: method.method },
      ...method.args.map((a: { toU8a(): Uint8Array; toString(): string }, i: number) => ({
        label: `arg: ${argNames[i] ?? i}`,
        bytes: a.toU8a(),
        note: a.toString().slice(0, 80),
      })),
    ];

    if (!ext.isSigned) return assembleLayout(raw, [...head, ...call]);

    const sig = ext.inner.signature;
    const signer: Uint8Array = sig.signer.toU8a();
    const multi = sig.multiSignature;
    const multiBytes: Uint8Array = multi.toU8a();
    const fine: RawPart[] = [
      ...head,
      { label: "signer type", bytes: signer.slice(0, 1), note: "MultiAddress variant" },
      { label: "signer", bytes: signer.slice(1), note: ext.signer.toString() },
      { label: "signature type", bytes: multiBytes.slice(0, 1), note: multi.type },
      { label: "signature", bytes: multiBytes.slice(1), note: `${multiBytes.length - 1} bytes` },
      { label: "era", bytes: sig.era.toU8a(), note: JSON.stringify(sig.era.toHuman()) },
      { label: "nonce", bytes: sig.nonce.toU8a(), note: `compact ${sig.nonce.toString()}` },
      { label: "tip", bytes: sig.tip.toU8a(), note: `compact ${sig.tip.toString()}` },
      ...call,
    ];
    const exact = assembleLayout(raw, fine);
    if (exact) return exact;

    const coarse: RawPart[] = [
      ...head,
      { label: "signature payload", bytes: sig.toU8a(), note: "signer + signature + transaction extensions" },
      ...call,
    ];
    return assembleLayout(raw, coarse);
  } catch {
    return null;
  }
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
  const hash = (await api.rpc.chain.getBlockHash(n)).toHex();
  const signed = await api.rpc.chain.getBlock(hash);
  const summary = summarize(api, signed, hash);
  if (withEvents) {
    // A failed event read must not break the whole list: leave `activity` unset for this block.
    const ev = await blockEvents(api, hash).catch(() => null);
    if (ev) {
      summary.activity = {
        reward: ev.reward,
        transferCount: ev.transfers.length,
        transferTotal: ev.transfers.reduce((sum, t) => sum + BigInt(t.amount), 0n).toString(),
      };
    }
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
        const hash = (await api.rpc.chain.getBlockHash(n)).toHex();
        const ev = await blockEvents(api, hash).catch(() => null);
        if (!ev) return [];
        return ev.transfers.map((t) => ({ block: n, timestamp: ev.timestamp, ...t }));
      })
    );
    for (const f of chunk) out.push(...f);
  }
  return out.slice(0, limit);
}

export interface AccountActivity {
  block: number;
  timestamp: number | null;
  kind: "transfer-in" | "transfer-out" | "mining-reward";
  extrinsicIndex: number | null;
  counterparty: string | null;
  amount: string; // raw
}

/**
 * An account's on-chain activity in the last `depth` blocks, read from events:
 * transfers in/out and block rewards it was paid as miner. Newest first.
 */
export async function getRecentAccountActivity(rpcUrl: string, address: string, depth: number): Promise<AccountActivity[]> {
  const api = await getApi(rpcUrl);
  const head = (await api.rpc.chain.getHeader()).number.toNumber();
  const nums: number[] = [];
  for (let n = head; n >= Math.max(1, head - depth + 1); n--) nums.push(n);
  const out: AccountActivity[] = [];
  for (let i = 0; i < nums.length; i += 25) {
    const chunk = await Promise.all(
      nums.slice(i, i + 25).map(async (n) => {
        const hash = (await api.rpc.chain.getBlockHash(n)).toHex();
        const ev = await blockEvents(api, hash).catch(() => null);
        if (!ev) return [];
        const rows: AccountActivity[] = [];
        if (ev.reward && ev.reward.author === address) {
          rows.push({ block: n, timestamp: ev.timestamp, kind: "mining-reward", extrinsicIndex: null, counterparty: null, amount: ev.reward.miner });
        }
        for (const t of ev.transfers) {
          if (t.to === address)
            rows.push({ block: n, timestamp: ev.timestamp, kind: "transfer-in", extrinsicIndex: t.extrinsicIndex, counterparty: t.from, amount: t.amount });
          if (t.from === address)
            rows.push({ block: n, timestamp: ev.timestamp, kind: "transfer-out", extrinsicIndex: t.extrinsicIndex, counterparty: t.to, amount: t.amount });
        }
        return rows;
      })
    );
    for (const rows of chunk) out.push(...rows);
  }
  return out;
}

export interface BlockRewardInfo {
  author: string;
  miner: string; // raw amount paid to the miner
  dev: string; // raw amount paid to the dev fund
}

// ----- On-chain events (shared, cached) -----

/**
 * Read an event field by name (as declared in runtime metadata), falling back
 * to position only when the event has exactly the expected number of fields.
 * Returns null rather than guessing if the shape is unexpected.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function eventField(data: any, name: string, index: number, arity: number): any | null {
  const named = data?.[name];
  if (named !== undefined && named !== null && typeof named !== "function") return named;
  return data?.length === arity ? data[index] : null;
}

/** Parse the runtime's blockReward.BlockRewardMinted { block_number, author, miner_reward, dev_reward } event. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function rewardFromEvents(events: any): BlockRewardInfo | null {
  for (const r of events) {
    if (r.event.section !== "blockReward" || r.event.method !== "BlockRewardMinted") continue;
    const author = eventField(r.event.data, "author", 1, 4);
    const miner = eventField(r.event.data, "minerReward", 2, 4);
    const dev = eventField(r.event.data, "devReward", 3, 4);
    if (author === null || miner === null || dev === null) return null;
    return { author: author.toString(), miner: miner.toString(), dev: dev.toString() };
  }
  return null;
}

/** balances.Transfer { from, to, amount } events. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function transfersFromEvents(events: any): { extrinsicIndex: number | null; from: string; to: string; amount: string }[] {
  const out: { extrinsicIndex: number | null; from: string; to: string; amount: string }[] = [];
  for (const r of events) {
    if (r.event.section !== "balances" || r.event.method !== "Transfer") continue;
    const from = eventField(r.event.data, "from", 0, 3);
    const to = eventField(r.event.data, "to", 1, 3);
    const amount = eventField(r.event.data, "amount", 2, 3);
    if (from === null || to === null || amount === null) continue;
    out.push({
      extrinsicIndex: r.phase.isApplyExtrinsic ? r.phase.asApplyExtrinsic.toNumber() : null,
      from: from.toString(),
      to: to.toString(),
      amount: amount.toString(),
    });
  }
  return out;
}

interface BlockEvents {
  reward: BlockRewardInfo | null;
  transfers: { extrinsicIndex: number | null; from: string; to: string; amount: string }[];
  timestamp: number | null;
}

/**
 * Events of a block never change once its hash is known, so they are cached
 * by hash. This lets the blocks table, the transfers list and the reward card
 * share one read per block instead of re-fetching on every poll.
 */
const EVENT_CACHE_MAX = 2000;
const eventCache = new Map<string, Promise<BlockEvents>>();

function blockEvents(api: ApiPromise, hash: string): Promise<BlockEvents> {
  const key = `${api.genesisHash.toHex()}:${hash}`;
  const hit = eventCache.get(key);
  if (hit) return hit;
  const p = (async () => {
    const apiAt = await api.at(hash);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const [events, now] = (await Promise.all([apiAt.query.system.events(), apiAt.query.timestamp.now()])) as any[];
    return { reward: rewardFromEvents(events), transfers: transfersFromEvents(events), timestamp: Number(now.toString()) || null };
  })();
  eventCache.set(key, p);
  p.catch(() => eventCache.delete(key)); // don't cache failures
  if (eventCache.size > EVENT_CACHE_MAX) eventCache.delete(eventCache.keys().next().value as string);
  return p;
}

export async function getBlock(
  rpcUrl: string,
  hashOrNumber: string
): Promise<{
  block: BlockSummary;
  extrinsics: ExtrinsicInfo[];
  events: BlockEvent[];
  canonical: boolean;
  reward: BlockRewardInfo | null;
} | null> {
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
          const [t] = transfersFromEvents([record]);
          if (t) transfers.push({ from: t.from, to: t.to, amount: t.amount });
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
        rawHex: ext.toHex(),
        layout: extrinsicLayout(ext),
      };
    });

    // Every event in the block, including ones no extrinsic caused
    // (e.g. block rewards minted at Finalization).
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const blockEventList: BlockEvent[] = (events as any[]).map((record: any, index: number) => ({
      index,
      phase: record.phase.type,
      extrinsicIndex: record.phase.isApplyExtrinsic ? record.phase.asApplyExtrinsic.toNumber() : null,
      section: record.event.section,
      method: record.event.method,
      data: record.event.data.toHuman(),
    }));

    // Best-effort canonical check: the block at this height on the best chain.
    const canonical = await api.rpc.chain.getBlockHash(block.number);
    return {
      block,
      extrinsics,
      events: blockEventList,
      canonical: canonical.toHex() === hash,
      reward: rewardFromEvents(events),
    };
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

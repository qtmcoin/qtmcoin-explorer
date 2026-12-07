// Client for the indexer REST API (see /indexer). Every function takes the
// indexer base URL of the active network.

export class IndexerError extends Error {
  constructor(
    public status: number,
    msg: string
  ) {
    super(msg);
  }
}

async function get<T>(base: string, path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, base.endsWith("/") ? base : base + "/");
  for (const [k, v] of Object.entries(params ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
  const res = await fetch(url, { cache: "no-store" });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new IndexerError(res.status, body.error ?? res.statusText);
  return body as T;
}

export type Range = "1h" | "24h" | "7d" | "30d" | "all";
export const RANGES: Range[] = ["1h", "24h", "7d", "30d", "all"];

export interface IndexerStatus {
  indexedHeight: number | null;
  chainHeight: number;
  lag: number | null;
  indexedBlocks: number;
}

export interface ExtrinsicRow {
  block_number: number;
  idx: number;
  hash: string;
  section: string;
  method: string;
  signer?: string | null;
  sig_scheme?: string | null;
  sig_bytes?: number | null;
  fee: string | null;
  success: boolean;
  error?: string | null;
  block_hash?: string;
  timestamp: number | null;
}

export interface TransferRow {
  block_number: number;
  extrinsic_idx: number | null;
  from_addr: string;
  to_addr: string;
  amount: string;
  timestamp: number | null;
}

export interface MiningPoint {
  fromBlock: number;
  toBlock: number;
  timestamp: number | null;
  avgBlockTime: number | null;
  difficulty: number | null;
  hashrate: number | null;
}

export interface MiningStats {
  range: Range;
  blocks: number;
  series: MiningPoint[];
  histogram: { fromSecs: number; toSecs: number | null; count: number }[];
  summary: { avgBlockTime100: number | null; difficulty: string | null; hashrate: number | null } | null;
}

export interface MinerRow {
  address: string;
  blocks: number;
  last_block: number;
  rewards: string;
}

export interface MinerDetail {
  address: string;
  blocks: number;
  first_block: number | null;
  last_block: number | null;
  rewards: string | null;
  blocksList: {
    number: number;
    hash: string;
    timestamp: number | null;
    extrinsic_count: number;
    reward: string;
    difficulty: string | null;
  }[];
  daily: { day: number; blocks: number; rewards: string }[];
}

export interface SearchResult {
  type: "block" | "extrinsic" | "account";
  id: string;
  label: string;
}

export const indexer = {
  status: (b: string) => get<IndexerStatus>(b, "api/status"),
  extrinsic: (b: string, id: string) =>
    get<{ extrinsics: ExtrinsicRow[] }>(b, `api/extrinsics/${encodeURIComponent(id)}`),
  accountExtrinsics: (b: string, addr: string, offset = 0, limit = 25) =>
    get<{ total: number; extrinsics: ExtrinsicRow[] }>(b, `api/accounts/${addr}/extrinsics`, { offset, limit }),
  accountTransfers: (b: string, addr: string, offset = 0, limit = 25) =>
    get<{ total: number; transfers: TransferRow[] }>(b, `api/accounts/${addr}/transfers`, { offset, limit }),
  mining: (b: string, range: Range) => get<MiningStats>(b, "api/mining", { range }),
  miners: (b: string, range: Range, limit = 50) =>
    get<{ range: Range; total: number; attributed: number; miners: MinerRow[] }>(b, "api/miners", { range, limit }),
  miner: (b: string, addr: string, offset = 0, limit = 25) =>
    get<MinerDetail>(b, `api/miners/${addr}`, { offset, limit }),
  search: (b: string, q: string) => get<{ results: SearchResult[] }>(b, "api/search", { q }),
};

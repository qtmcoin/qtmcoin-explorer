// REST API over the indexed data. Plain node:http — no framework needed.

import http from "node:http";
import { decodeAddress, encodeAddress } from "@polkadot/util-crypto";
import { pool } from "./db.js";
import type { Indexer } from "./indexer.js";

type Params = Record<string, string>;
type Handler = (params: Params, query: URLSearchParams) => Promise<unknown>;

class HttpError extends Error {
  constructor(
    public status: number,
    msg: string
  ) {
    super(msg);
  }
}

const RANGES: Record<string, number | null> = {
  "1h": 3_600_000,
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
  all: null,
};

function intParam(q: URLSearchParams, name: string, def: number, max: number): number {
  const v = Number(q.get(name) ?? def);
  if (!Number.isInteger(v) || v < 0) throw new HttpError(400, `invalid ${name}`);
  return Math.min(v, max);
}

function rangeParam(q: URLSearchParams): { range: string; sinceMs: number | null } {
  const range = q.get("range") ?? "24h";
  if (!(range in RANGES)) throw new HttpError(400, `range must be one of ${Object.keys(RANGES).join(", ")}`);
  const span = RANGES[range];
  return { range, sinceMs: span === null ? null : Date.now() - span };
}

export function createServer(indexer: Indexer) {
  /** Canonicalize any SS58/hex address to the chain's prefix, as stored by the indexer. */
  const normalize = (addr: string): string => {
    try {
      return encodeAddress(decodeAddress(addr), indexer.ss58);
    } catch {
      throw new HttpError(400, "invalid address");
    }
  };

  const routes: [string, RegExp, Handler][] = [];
  const get = (pattern: string, h: Handler) => {
    const re = new RegExp("^" + pattern.replace(/:(\w+)/g, "(?<$1>[^/]+)") + "/?$");
    routes.push(["GET", re, h]);
  };

  get("/api/status", async () => {
    const { rows } = await pool.query("SELECT MAX(number) AS height, COUNT(*)::int AS blocks FROM blocks");
    const height = rows[0].height as number | null;
    return {
      indexedHeight: height,
      chainHeight: indexer.chainHeight,
      lag: height === null ? null : Math.max(0, indexer.chainHeight - height),
      indexedBlocks: rows[0].blocks,
    };
  });

  get("/api/blocks", async (_, q) => {
    const limit = intParam(q, "limit", 20, 100);
    const before = q.get("before");
    const { rows } = await pool.query(
      `SELECT number, hash, timestamp, extrinsic_count, event_count, author, difficulty
         FROM blocks ${before ? "WHERE number < $2" : ""} ORDER BY number DESC LIMIT $1`,
      before ? [limit, Number(before)] : [limit]
    );
    return { blocks: rows };
  });

  // Extrinsic by hash, or by "<block>-<index>".
  get("/api/extrinsics/:id", async (p) => {
    const id = decodeURIComponent(p.id);
    const loc = /^(\d+)-(\d+)$/.exec(id);
    const sql = `SELECT e.block_number, e.idx, e.hash, e.section, e.method, e.signer, e.sig_scheme, e.sig_bytes,
                        e.fee, e.success, e.error, b.hash AS block_hash, b.timestamp
                   FROM extrinsics e JOIN blocks b ON b.number = e.block_number`;
    const { rows } = loc
      ? await pool.query(`${sql} WHERE e.block_number = $1 AND e.idx = $2`, [Number(loc[1]), Number(loc[2])])
      : await pool.query(`${sql} WHERE e.hash = $1 ORDER BY e.block_number DESC LIMIT 20`, [id.toLowerCase()]);
    if (rows.length === 0) throw new HttpError(404, "extrinsic not found");
    return { extrinsics: rows };
  });

  get("/api/accounts/:address/extrinsics", async (p, q) => {
    const addr = normalize(p.address);
    const limit = intParam(q, "limit", 25, 100);
    const offset = intParam(q, "offset", 0, 1_000_000);
    const [{ rows }, count] = await Promise.all([
      pool.query(
        `SELECT e.block_number, e.idx, e.hash, e.section, e.method, e.fee, e.success, b.timestamp
           FROM extrinsics e JOIN blocks b ON b.number = e.block_number
          WHERE e.signer = $1 ORDER BY e.block_number DESC, e.idx DESC LIMIT $2 OFFSET $3`,
        [addr, limit, offset]
      ),
      pool.query("SELECT COUNT(*)::int AS n FROM extrinsics WHERE signer = $1", [addr]),
    ]);
    return { total: count.rows[0].n, extrinsics: rows };
  });

  get("/api/accounts/:address/transfers", async (p, q) => {
    const addr = normalize(p.address);
    const limit = intParam(q, "limit", 25, 100);
    const offset = intParam(q, "offset", 0, 1_000_000);
    const [{ rows }, count] = await Promise.all([
      pool.query(
        `SELECT t.block_number, t.extrinsic_idx, t.from_addr, t.to_addr, t.amount, b.timestamp
           FROM transfers t JOIN blocks b ON b.number = t.block_number
          WHERE t.from_addr = $1 OR t.to_addr = $1
          ORDER BY t.block_number DESC, t.event_idx DESC LIMIT $2 OFFSET $3`,
        [addr, limit, offset]
      ),
      pool.query("SELECT COUNT(*)::int AS n FROM transfers WHERE from_addr = $1 OR to_addr = $1", [addr]),
    ]);
    return { total: count.rows[0].n, transfers: rows };
  });

  /**
   * Mining statistics over a time range:
   *  - series: bucketed avg block time, difficulty, estimated hashrate
   *  - histogram: distribution of block intervals (10s bins, last bin = 120s+)
   * Estimated hashrate = difficulty / avg block time (expected hashes per block
   * equals difficulty, since the target is MAX / difficulty).
   */
  get("/api/mining", async (_, q) => {
    const { range, sinceMs } = rangeParam(q);
    const points = intParam(q, "points", 120, 500);
    const where = sinceMs === null ? "" : "WHERE timestamp >= $1";
    const args = sinceMs === null ? [] : [sinceMs];

    const bounds = await pool.query(
      `SELECT MIN(number) AS lo, MAX(number) AS hi, COUNT(*)::int AS n FROM blocks ${where}`,
      args
    );
    const { lo, hi, n } = bounds.rows[0] as { lo: number | null; hi: number | null; n: number };
    if (lo === null || hi === null || n < 2) return { range, blocks: n, series: [], histogram: [], summary: null };

    const size = Math.max(1, Math.ceil((hi - lo + 1) / points));
    const series = await pool.query(
      `SELECT MIN(number) AS from_block, MAX(number) AS to_block, MIN(timestamp) AS t0, MAX(timestamp) AS t1,
              COUNT(*)::int AS n, AVG(difficulty)::text AS difficulty
         FROM blocks WHERE number BETWEEN $1 AND $2
        GROUP BY (number - $1) / $3 ORDER BY 1`,
      [lo, hi, size]
    );
    // Block time for a bucket spans from the previous bucket's last block so single-block buckets work.
    let prevEnd: { block: number; t: number } | null = null;
    const out = [];
    for (const r of series.rows) {
      const start = prevEnd ?? { block: r.from_block, t: r.t0 };
      const blocks = r.to_block - start.block;
      const avgBlockTime = blocks > 0 && r.t1 !== null && start.t !== null ? (r.t1 - start.t) / 1000 / blocks : null;
      const difficulty = r.difficulty === null ? null : Number(r.difficulty);
      out.push({
        fromBlock: r.from_block,
        toBlock: r.to_block,
        timestamp: r.t1,
        avgBlockTime,
        difficulty,
        hashrate: difficulty !== null && avgBlockTime ? difficulty / avgBlockTime : null,
      });
      prevEnd = { block: r.to_block, t: r.t1 };
    }

    const hist = await pool.query(
      `SELECT LEAST(FLOOR(dt / 10000), 12)::int AS bin, COUNT(*)::int AS count FROM (
         SELECT timestamp - LAG(timestamp) OVER (ORDER BY number) AS dt FROM blocks WHERE number BETWEEN $1 AND $2
       ) x WHERE dt IS NOT NULL AND dt >= 0 GROUP BY 1 ORDER BY 1`,
      [lo, hi]
    );
    const histogram = Array.from({ length: 13 }, (_, i) => ({
      fromSecs: i * 10,
      toSecs: i === 12 ? null : (i + 1) * 10,
      count: hist.rows.find((r) => r.bin === i)?.count ?? 0,
    }));

    const recent = await pool.query(
      `SELECT number, timestamp FROM blocks WHERE timestamp IS NOT NULL ORDER BY number DESC LIMIT 101`
    );
    const rs = recent.rows;
    const avgRecent =
      rs.length > 1 ? (rs[0].timestamp - rs[rs.length - 1].timestamp) / 1000 / (rs[0].number - rs[rs.length - 1].number) : null;
    const diffRow = await pool.query(
      "SELECT difficulty::text FROM blocks WHERE difficulty IS NOT NULL ORDER BY number DESC LIMIT 1"
    );
    const lastDiff: string | null = diffRow.rows[0]?.difficulty ?? null;
    return {
      range,
      blocks: n,
      series: out,
      histogram,
      summary: {
        avgBlockTime100: avgRecent,
        difficulty: lastDiff,
        hashrate: lastDiff !== null && avgRecent ? Number(lastDiff) / avgRecent : null,
      },
    };
  });

  get("/api/miners", async (_, q) => {
    const { range, sinceMs } = rangeParam(q);
    const limit = intParam(q, "limit", 25, 100);
    const where = sinceMs === null ? "" : "WHERE timestamp >= $2";
    const args: unknown[] = sinceMs === null ? [limit] : [limit, sinceMs];
    const [{ rows }, totals] = await Promise.all([
      pool.query(
        `SELECT author AS address, COUNT(*)::int AS blocks, MAX(number) AS last_block, SUM(reward)::text AS rewards
           FROM blocks ${where ? where + " AND" : "WHERE"} author IS NOT NULL
          GROUP BY author ORDER BY blocks DESC, last_block DESC LIMIT $1`,
        args
      ),
      pool.query(
        `SELECT COUNT(*)::int AS total, COUNT(author)::int AS attributed FROM blocks ${sinceMs === null ? "" : "WHERE timestamp >= $1"}`,
        sinceMs === null ? [] : [sinceMs]
      ),
    ]);
    return { range, total: totals.rows[0].total, attributed: totals.rows[0].attributed, miners: rows };
  });

  get("/api/miners/:address", async (p, q) => {
    const addr = normalize(p.address);
    const limit = intParam(q, "limit", 25, 100);
    const offset = intParam(q, "offset", 0, 1_000_000);
    const [stats, blocks, daily] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS blocks, MIN(number) AS first_block, MAX(number) AS last_block,
                SUM(reward)::text AS rewards FROM blocks WHERE author = $1`,
        [addr]
      ),
      pool.query(
        `SELECT number, hash, timestamp, extrinsic_count, reward::text, difficulty::text
           FROM blocks WHERE author = $1 ORDER BY number DESC LIMIT $2 OFFSET $3`,
        [addr, limit, offset]
      ),
      pool.query(
        `SELECT (timestamp / 86400000) * 86400000 AS day, COUNT(*)::int AS blocks, SUM(reward)::text AS rewards
           FROM blocks WHERE author = $1 AND timestamp IS NOT NULL GROUP BY 1 ORDER BY 1 DESC LIMIT 90`,
        [addr]
      ),
    ]);
    return { address: addr, ...stats.rows[0], blocksList: blocks.rows, daily: daily.rows.reverse() };
  });

  /**
   * Universal search. Exact matches (block number/hash, extrinsic hash, address)
   * first, then full-text over extrinsic pallet/method/args.
   */
  get("/api/search", async (_, q) => {
    const term = (q.get("q") ?? "").trim();
    if (!term) return { results: [] };
    const results: { type: string; id: string; label: string }[] = [];

    if (/^\d+$/.test(term)) {
      const r = await pool.query("SELECT number FROM blocks WHERE number = $1", [Number(term)]);
      if (r.rows[0]) results.push({ type: "block", id: term, label: `Block #${term}` });
    }
    if (/^0x[0-9a-fA-F]{64}$/.test(term)) {
      const h = term.toLowerCase();
      const [b, e] = await Promise.all([
        pool.query("SELECT number FROM blocks WHERE hash = $1", [h]),
        pool.query("SELECT block_number, idx, section, method FROM extrinsics WHERE hash = $1 LIMIT 10", [h]),
      ]);
      for (const r of b.rows) results.push({ type: "block", id: String(r.number), label: `Block #${r.number}` });
      for (const r of e.rows)
        results.push({
          type: "extrinsic",
          id: `${r.block_number}-${r.idx}`,
          label: `Extrinsic ${r.block_number}-${r.idx} (${r.section}.${r.method})`,
        });
    }
    try {
      if (results.length > 0) throw new Error("already matched a block/extrinsic");
      const addr = encodeAddress(decodeAddress(term), indexer.ss58);
      results.push({ type: "account", id: addr, label: `Account ${addr}` });
    } catch {
      /* not an address */
    }

    if (results.length === 0 && term.length >= 2) {
      const { rows } = await pool.query(
        `SELECT block_number, idx, section, method FROM extrinsics
          WHERE search @@ plainto_tsquery('simple', $1) OR (section || '.' || method) ILIKE $2
          ORDER BY block_number DESC, idx DESC LIMIT 50`,
        [term, `%${term.replace(/[%_\\]/g, "\\$&")}%`]
      );
      for (const r of rows)
        results.push({
          type: "extrinsic",
          id: `${r.block_number}-${r.idx}`,
          label: `${r.section}.${r.method} in block #${r.block_number}`,
        });
    }
    return { results };
  });

  return http.createServer(async (req, res) => {
    res.setHeader("Access-Control-Allow-Origin", process.env.CORS_ORIGIN ?? "*");
    res.setHeader("Content-Type", "application/json");
    if (req.method === "OPTIONS") {
      res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
      res.writeHead(204).end();
      return;
    }
    const url = new URL(req.url ?? "/", "http://localhost");
    for (const [method, re, handler] of routes) {
      const m = re.exec(url.pathname);
      if (!m || method !== req.method) continue;
      try {
        const body = await handler(m.groups ?? {}, url.searchParams);
        res.writeHead(200).end(JSON.stringify(body));
      } catch (e) {
        const status = e instanceof HttpError ? e.status : 500;
        if (status === 500) console.error(e);
        res.writeHead(status).end(JSON.stringify({ error: status === 500 ? "internal error" : (e as Error).message }));
      }
      return;
    }
    res.writeHead(404).end(JSON.stringify({ error: "not found" }));
  });
}

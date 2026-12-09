// Chain follower: backfills history, follows new heads, handles PoW reorgs.

import { ApiPromise, WsProvider } from "@polkadot/api";
import type { SignedBlock } from "@polkadot/types/interfaces";
import { encodeAddress } from "@polkadot/util-crypto";
import { u8aToHex } from "@polkadot/util";
import type { PoolClient } from "pg";
import { pool } from "./db.js";

const POW_ENGINE = "pow_";
const SPHINCS_SIG_LEN = 7856;
/** How many top blocks to re-verify against the canonical chain on every tick. */
const REORG_CHECK_DEPTH = Number(process.env.REORG_CHECK_DEPTH ?? 32);
const FETCH_CONCURRENCY = Number(process.env.FETCH_CONCURRENCY ?? 8);

const log = (...a: unknown[]) => console.log(new Date().toISOString(), "[indexer]", ...a);

class ReorgDetected extends Error {}

const CONNECT_TIMEOUT_MS = 5000;

export function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      }
    );
  });
}

/**
 * Read an event field by its metadata name, falling back to position only when
 * the event has exactly the expected arity; null if the shape is unexpected.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function eventField(data: any, name: string, index: number, arity: number): any | null {
  const named = data?.[name];
  if (named !== undefined && named !== null && typeof named !== "function") return named;
  return data?.length === arity ? data[index] : null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function rewardFromRecords(records: any[]): { author: string; miner: string; dev: string } | null {
  const r = records.find((x) => x.event.section === "blockReward" && x.event.method === "BlockRewardMinted");
  if (!r) return null;
  const author = eventField(r.event.data, "author", 1, 4);
  const miner = eventField(r.event.data, "minerReward", 2, 4);
  const dev = eventField(r.event.data, "devReward", 3, 4);
  if (author === null || miner === null || dev === null) return null;
  return { author: author.toString(), miner: miner.toString(), dev: dev.toString() };
}

export class Indexer {
  api!: ApiPromise;
  provider!: WsProvider;
  chainHeight = 0;
  private running = false;
  private rerun = false;

  constructor(
    private rpcUrl: string,
    private startBlock: number
  ) {}

  get ss58(): number {
    return this.api.registry.chainSS58 ?? 42;
  }

  private connected = false;
  private reconnecting = false;

  async start() {
    await this.connect();
    // Safety net: re-check the chain periodically even if head subscriptions stall.
    setInterval(() => this.connected && this.trigger(), 30_000);
  }

  /**
   * Connect with a fresh API instance and re-subscribe to new heads. On
   * disconnect (e.g. the node restarts) reconnect from scratch; previously the
   * head subscription silently died and the indexer stopped following the chain.
   * A restarted dev chain keeps the same genesis but every later block differs,
   * which rollbackDivergedTip() detects and repairs.
   */
  private async connect(): Promise<void> {
    for (;;) {
      try {
        const provider = new WsProvider(this.rpcUrl, false);
        let api: ApiPromise;
        try {
          // provider.connect() can hang forever when the node is down; bound every attempt.
          api = await withTimeout(
            (async () => {
              await provider.connect();
              await provider.isReady;
              return ApiPromise.create({ provider, noInitWarn: true, throwOnConnect: true });
            })(),
            CONNECT_TIMEOUT_MS,
            "connect timed out"
          );
        } catch (e) {
          provider.disconnect().catch(() => {});
          throw e;
        }
        this.provider = provider;
        this.api = api;
        this.connected = true;
        log(`connected to ${this.rpcUrl} (${(await api.rpc.system.chain()).toString()})`);

        provider.on("disconnected", () => {
          if (!this.connected || this.provider !== provider) return;
          this.connected = false;
          log("node disconnected; reconnecting");
          api.disconnect().catch(() => {});
          this.scheduleReconnect();
        });

        await this.checkGenesis();
        await api.rpc.chain.subscribeNewHeads(async (header) => {
          this.chainHeight = header.number.toNumber();
          await this.sampleDifficulty(this.chainHeight + 1);
          this.trigger();
        });
        this.trigger();
        return;
      } catch (e) {
        log(`connect failed: ${(e as Error).message}; retrying in 3s`);
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  private scheduleReconnect() {
    if (this.reconnecting) return;
    this.reconnecting = true;
    setTimeout(() => {
      this.connect().finally(() => (this.reconnecting = false));
    }, 2500);
  }

  /** If the node now runs a different chain spec (new genesis), discard everything indexed from the old one. */
  private async checkGenesis() {
    const genesis = this.api.genesisHash.toHex();
    const { rows } = await pool.query<{ value: string }>("SELECT value FROM meta WHERE key = 'genesis_hash'");
    const known = rows[0]?.value;
    if (known && known !== genesis) {
      log(`chain reset detected (genesis ${known.slice(0, 10)}… -> ${genesis.slice(0, 10)}…); clearing indexed data`);
      await pool.query("DELETE FROM blocks"); // cascades to extrinsics, events, transfers
      await pool.query("DELETE FROM difficulty_samples");
    }
    if (known !== genesis) {
      await pool.query(
        "INSERT INTO meta (key, value) VALUES ('genesis_hash', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
        [genesis]
      );
    }
  }

  /** Coalesce triggers: at most one sync running, at most one queued. */
  private trigger() {
    if (this.running) {
      this.rerun = true;
      return;
    }
    this.running = true;
    (async () => {
      do {
        this.rerun = false;
        try {
          await this.sync();
        } catch (e) {
          log("sync error:", (e as Error).message);
          await new Promise((r) => setTimeout(r, 3000));
          this.rerun = true;
        }
      } while (this.rerun);
      this.running = false;
    })();
  }

  /**
   * The node's difficulty is not in the header. `mining_getWork` reports the
   * difficulty of the block template currently being mined, i.e. for the next
   * height. Nodes that are not mining return an error; we then record nothing.
   */
  private async sampleDifficulty(forBlock: number) {
    try {
      const work = (await this.provider.send("mining_getWork", [])) as { difficulty: string };
      await pool.query(
        `INSERT INTO difficulty_samples (for_block, difficulty) VALUES ($1, $2)
         ON CONFLICT (for_block) DO UPDATE SET difficulty = EXCLUDED.difficulty, observed_at = now()`,
        [forBlock, work.difficulty]
      );
    } catch {
      /* node not mining or RPC not exposed */
    }
  }

  private async sync() {
    if (!this.connected) return;
    const best = (await this.api.rpc.chain.getHeader()).number.toNumber();
    this.chainHeight = Math.max(this.chainHeight, best);

    await this.rollbackDivergedTip(best);

    const { rows } = await pool.query<{ max: number | null }>("SELECT MAX(number) AS max FROM blocks");
    let next = rows[0].max === null ? this.startBlock : rows[0].max + 1;
    if (next > best) return;
    if (best - next > 10) log(`backfilling #${next} → #${best}`);

    while (next <= best) {
      const batchEnd = Math.min(best, next + FETCH_CONCURRENCY * 4 - 1);
      const nums = Array.from({ length: batchEnd - next + 1 }, (_, i) => next + i);
      const fetched: Awaited<ReturnType<Indexer["fetchBlock"]>>[] = [];
      for (let i = 0; i < nums.length; i += FETCH_CONCURRENCY) {
        fetched.push(...(await Promise.all(nums.slice(i, i + FETCH_CONCURRENCY).map((n) => this.fetchBlock(n)))));
      }
      try {
        for (const b of fetched) await this.store(b);
      } catch (e) {
        if (e instanceof ReorgDetected) {
          log(e.message);
          this.rerun = true;
          return;
        }
        throw e;
      }
      next = batchEnd + 1;
      if (best - next > 1000 && next % 1000 < FETCH_CONCURRENCY * 4) log(`indexed #${next - 1}`);
    }
  }

  /** Delete stored blocks that are no longer on the best chain. */
  private async rollbackDivergedTip(best: number) {
    // Anything above the node's best block is no longer on its chain (e.g. after a
    // dev chain was reset); drop it in one statement instead of 32 rows per sync.
    const above = await pool.query("DELETE FROM blocks WHERE number > $1", [best]);
    if (above.rowCount) log(`chain is shorter than indexed data: removed ${above.rowCount} blocks above #${best}`);
    const { rows } = await pool.query<{ number: number; hash: string }>(
      "SELECT number, hash FROM blocks ORDER BY number DESC LIMIT $1",
      [REORG_CHECK_DEPTH]
    );
    let rollbackFrom: number | null = null;
    for (const r of rows) {
      if (r.number > best) {
        rollbackFrom = r.number;
        continue;
      }
      const canonical = (await this.api.rpc.chain.getBlockHash(r.number)).toHex();
      if (canonical === r.hash) break;
      rollbackFrom = r.number;
    }
    if (rollbackFrom !== null) {
      log(`reorg: rolling back from #${rollbackFrom}`);
      await pool.query("DELETE FROM blocks WHERE number >= $1", [rollbackFrom]);
    }
  }

  private async fetchBlock(n: number) {
    const hash = await this.api.rpc.chain.getBlockHash(n);
    const [signed, apiAt] = await Promise.all([this.api.rpc.chain.getBlock(hash), this.api.at(hash)]);
    const [events, runtime] = await Promise.all([apiAt.query.system.events(), this.api.rpc.state.getRuntimeVersion(hash)]);
    return { n, hash: hash.toHex(), signed, events, specVersion: runtime.specVersion.toNumber() };
  }

  private decodeDigest(signed: SignedBlock) {
    let nonce: string | null = null;
    let work: string | null = null;
    let author: string | null = null;
    for (const item of signed.block.header.digest.logs) {
      if (item.isSeal && item.asSeal[0].toUtf8() === POW_ENGINE) {
        const bytes = item.asSeal[1].toU8a(true);
        if (bytes.length >= 40) {
          nonce = new DataView(bytes.buffer, bytes.byteOffset, 8).getBigUint64(0, true).toString();
          work = u8aToHex(bytes.slice(8, 40));
        }
      } else if (item.isPreRuntime && item.asPreRuntime[0].toUtf8() === POW_ENGINE) {
        const bytes = item.asPreRuntime[1].toU8a(true);
        if (bytes.length === 32) author = encodeAddress(bytes, this.ss58);
      }
    }
    return { nonce, work, author };
  }

  private async store(b: Awaited<ReturnType<Indexer["fetchBlock"]>>) {
    const { n, hash, signed, events, specVersion } = b;
    const header = signed.block.header;
    const parentHash = header.parentHash.toHex();

    const client: PoolClient = await pool.connect();
    try {
      await client.query("BEGIN");

      if (n > this.startBlock) {
        const parent = await client.query<{ hash: string }>("SELECT hash FROM blocks WHERE number = $1", [n - 1]);
        if (parent.rows[0] && parent.rows[0].hash !== parentHash) {
          await client.query("ROLLBACK");
          await pool.query("DELETE FROM blocks WHERE number >= $1", [n - 1]);
          throw new ReorgDetected(`reorg at #${n}: parent mismatch, rolled back from #${n - 1}`);
        }
      }

      const { nonce, work, author: digestAuthor } = this.decodeDigest(signed);
      let timestamp: number | null = null;
      for (const ext of signed.block.extrinsics) {
        if (ext.method.section === "timestamp" && ext.method.method === "set") {
          timestamp = Number(ext.method.args[0].toString());
        }
      }
      const diff = await client.query<{ difficulty: string }>(
        "SELECT difficulty FROM difficulty_samples WHERE for_block = $1",
        [n]
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const records = events as any as any[];
      // Actual reward from the runtime's blockReward.BlockRewardMinted
      // { block_number, author, miner_reward, dev_reward } event; null if none was minted.
      const reward = rewardFromRecords(records);
      // Credit the block to the account the runtime actually paid; fall back to the digest.
      const author = reward?.author ?? digestAuthor;

      await client.query(
        `INSERT INTO blocks (number, hash, parent_hash, state_root, extrinsics_root, timestamp,
           extrinsic_count, event_count, nonce, work, author, difficulty, reward, dev_reward, spec_version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          n,
          hash,
          parentHash,
          header.stateRoot.toHex(),
          header.extrinsicsRoot.toHex(),
          timestamp,
          signed.block.extrinsics.length,
          records.length,
          nonce,
          work,
          author,
          diff.rows[0]?.difficulty ?? null,
          reward?.miner ?? "0",
          reward?.dev ?? "0",
          specVersion,
        ]
      );

      // Per-extrinsic outcome, fee, and events.
      const perExt = new Map<number, { success: boolean; error: string | null; fee: string | null }>();
      for (let i = 0; i < records.length; i++) {
        const { event, phase } = records[i];
        const extIdx: number | null = phase.isApplyExtrinsic ? phase.asApplyExtrinsic.toNumber() : null;
        await client.query(
          "INSERT INTO events (block_number, idx, extrinsic_idx, section, method, data) VALUES ($1,$2,$3,$4,$5,$6)",
          [n, i, extIdx, event.section, event.method, JSON.stringify(event.data.toHuman())]
        );
        if (extIdx === null) continue;
        const st = perExt.get(extIdx) ?? { success: true, error: null, fee: null };
        if (event.section === "system" && event.method === "ExtrinsicFailed") {
          st.success = false;
          const dispatchError = event.data[0];
          if (dispatchError.isModule) {
            const meta = this.api.registry.findMetaError(dispatchError.asModule);
            st.error = `${meta.section}.${meta.name}`;
          } else {
            st.error = dispatchError.toString();
          }
        } else if (event.section === "transactionPayment" && event.method === "TransactionFeePaid") {
          st.fee = event.data[1].toString(); // (who, actual_fee, tip)
        } else if (event.section === "balances" && event.method === "Transfer") {
          const from = eventField(event.data, "from", 0, 3);
          const to = eventField(event.data, "to", 1, 3);
          const amount = eventField(event.data, "amount", 2, 3);
          if (from === null || to === null || amount === null) continue;
          await client.query(
            "INSERT INTO transfers (block_number, event_idx, extrinsic_idx, from_addr, to_addr, amount) VALUES ($1,$2,$3,$4,$5,$6)",
            [n, i, extIdx, from.toString(), to.toString(), amount.toString()]
          );
        }
        perExt.set(extIdx, st);
      }

      for (let idx = 0; idx < signed.block.extrinsics.length; idx++) {
        const ext = signed.block.extrinsics[idx];
        const st = perExt.get(idx) ?? { success: true, error: null, fee: null };
        let sigScheme: string | null = null;
        let sigBytes: number | null = null;
        if (ext.isSigned) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const multi = (ext as any).inner?.signature?.multiSignature;
          const variant: string | null = multi && typeof multi.type === "string" ? multi.type : null;
          sigBytes = (variant ? multi.value : ext.signature).toU8a(true).length;
          sigScheme = sigBytes === SPHINCS_SIG_LEN ? "SLH-DSA-SHA2-128s" : (variant ?? ext.signature.toRawType());
        }
        await client.query(
          `INSERT INTO extrinsics (block_number, idx, hash, section, method, args, signer, sig_scheme, sig_bytes,
             nonce, tip, fee, success, error)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            n,
            idx,
            ext.hash.toHex(),
            ext.method.section,
            ext.method.method,
            JSON.stringify(ext.method.args.map((a) => a.toHuman())),
            ext.isSigned ? ext.signer.toString() : null,
            sigScheme,
            sigBytes,
            ext.isSigned ? ext.nonce.toNumber() : null,
            ext.isSigned ? ext.tip.toString() : null,
            st.fee,
            st.success,
            st.error,
          ]
        );
      }

      await client.query("COMMIT");
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }
}

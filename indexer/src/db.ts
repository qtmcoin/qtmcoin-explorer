import pg from "pg";

// BIGINT (int8) -> JS number. Only used for timestamps (ms) and counts, all < 2^53.
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://qtmcoin:qtmcoin@127.0.0.1:5432/qtmcoin_explorer",
  max: Number(process.env.DB_POOL_SIZE ?? 10),
});

// Idempotent schema. Child tables cascade from `blocks`, so a reorg rollback
// is a single `DELETE FROM blocks WHERE number >= $1`.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS blocks (
  number           INTEGER PRIMARY KEY,
  hash             TEXT NOT NULL UNIQUE,
  parent_hash      TEXT NOT NULL,
  state_root       TEXT NOT NULL,
  extrinsics_root  TEXT NOT NULL,
  timestamp        BIGINT,
  extrinsic_count  INTEGER NOT NULL,
  event_count      INTEGER NOT NULL,
  nonce            NUMERIC(20, 0),
  work             TEXT,
  author           TEXT,
  difficulty       NUMERIC(40, 0),
  reward           NUMERIC(40, 0) NOT NULL,   -- miner share, from blockReward.BlockRewardMinted
  dev_reward       NUMERIC(40, 0) NOT NULL DEFAULT 0,
  spec_version     INTEGER NOT NULL,
  indexed_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS blocks_author_idx ON blocks (author, number DESC) WHERE author IS NOT NULL;
CREATE INDEX IF NOT EXISTS blocks_timestamp_idx ON blocks (timestamp);

CREATE TABLE IF NOT EXISTS extrinsics (
  block_number  INTEGER NOT NULL REFERENCES blocks (number) ON DELETE CASCADE,
  idx           INTEGER NOT NULL,
  hash          TEXT NOT NULL,
  section       TEXT NOT NULL,
  method        TEXT NOT NULL,
  args          JSONB NOT NULL,
  signer        TEXT,
  sig_scheme    TEXT,
  sig_bytes     INTEGER,
  nonce         INTEGER,
  tip           NUMERIC(40, 0),
  fee           NUMERIC(40, 0),
  success       BOOLEAN NOT NULL,
  error         TEXT,
  search        TSVECTOR GENERATED ALWAYS AS (
                  to_tsvector('simple', section || ' ' || method || ' ' || section || '.' || method || ' ' || args::text)
                ) STORED,
  PRIMARY KEY (block_number, idx)
);
CREATE INDEX IF NOT EXISTS extrinsics_hash_idx ON extrinsics (hash);
CREATE INDEX IF NOT EXISTS extrinsics_signer_idx ON extrinsics (signer, block_number DESC) WHERE signer IS NOT NULL;
CREATE INDEX IF NOT EXISTS extrinsics_search_idx ON extrinsics USING GIN (search);

CREATE TABLE IF NOT EXISTS events (
  block_number   INTEGER NOT NULL REFERENCES blocks (number) ON DELETE CASCADE,
  idx            INTEGER NOT NULL,
  extrinsic_idx  INTEGER,
  section        TEXT NOT NULL,
  method         TEXT NOT NULL,
  data           JSONB NOT NULL,
  PRIMARY KEY (block_number, idx)
);

CREATE TABLE IF NOT EXISTS transfers (
  block_number   INTEGER NOT NULL REFERENCES blocks (number) ON DELETE CASCADE,
  event_idx      INTEGER NOT NULL,
  extrinsic_idx  INTEGER,
  from_addr      TEXT NOT NULL,
  to_addr        TEXT NOT NULL,
  amount         NUMERIC(40, 0) NOT NULL,
  PRIMARY KEY (block_number, event_idx)
);
CREATE INDEX IF NOT EXISTS transfers_from_idx ON transfers (from_addr, block_number DESC);
CREATE INDEX IF NOT EXISTS transfers_to_idx ON transfers (to_addr, block_number DESC);

-- Difficulty is not in the block header; the indexer samples mining_getWork
-- when each new head arrives and records it for the next height.
CREATE TABLE IF NOT EXISTS difficulty_samples (
  for_block    INTEGER PRIMARY KEY,
  difficulty   NUMERIC(40, 0) NOT NULL,
  observed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

/**
 * Bump when stored values change meaning. v2: `reward` holds the on-chain
 * miner reward from events (v1 stored a formula value) and `dev_reward` and
 * reward-based author attribution were added. Older data cannot be corrected
 * in place, so indexed blocks are dropped and re-indexed from the chain.
 */
const SCHEMA_VERSION = "2";

export async function migrate() {
  await pool.query(SCHEMA);
  await pool.query("ALTER TABLE blocks ADD COLUMN IF NOT EXISTS dev_reward NUMERIC(40, 0) NOT NULL DEFAULT 0");
  await pool.query("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const { rows } = await pool.query<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'");
  if (rows[0]?.value !== SCHEMA_VERSION) {
    const { rows: c } = await pool.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM blocks");
    if (c[0].n > 0) {
      console.log(`[db] schema ${rows[0]?.value ?? "1"} -> ${SCHEMA_VERSION}: re-indexing ${c[0].n} blocks from the chain`);
      await pool.query("DELETE FROM blocks"); // cascades to extrinsics, events, transfers
    }
    await pool.query(
      "INSERT INTO meta (key, value) VALUES ('schema_version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value",
      [SCHEMA_VERSION]
    );
  }
}

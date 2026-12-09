# QTMCoin Explorer

Block explorer for the QTMCoin network: blocks, transactions, accounts, and proof-of-work mining statistics.

```
 ┌──────────────────────────┐        WebSocket RPC (live)        ┌──────────────────────────┐
 │    Explorer (Browser)    │ ─────────────────────────────────▶ │       qtmcoin-node       │
 │   Next.js · React · TW   │   blocks · balances · difficulty   │  Substrate RPC · mining  │
 └──────────────────────────┘                                    └──────────────────────────┘
              │                                                                ▲
              │ REST (history)                                   WebSocket RPC │
              ▼                                                                │
 ┌──────────────────────────┐                                    ┌──────────────────────────┐
 │     Indexer REST API     │ ◀───────────────────────────────── │     Indexer Follower     │
 │  search · miners · stats │          same Node process         │ backfill · heads · reorg │
 └──────────────────────────┘                                    └──────────────────────────┘
              │                                                                │
              └──────────────────────────────┬─────────────────────────────────┘
                                             ▼
                              ┌──────────────────────────┐
                              │        PostgreSQL        │
                              │  blocks · txs · events   │
                              └──────────────────────────┘
```

The indexer is optional. Without it the explorer still shows live blocks, block/extrinsic details, balances, the
emission schedule and a recent block-time distribution; features that need history show a notice instead.

## Quick Start (frontend only)

```bash
npm install
npm run dev            # http://localhost:3000
```

Requires a node with WebSocket RPC (default `ws://127.0.0.1:9944`), e.g.
`qtmcoin-node --dev --base-path ./qtmcoin-data --mine`.

> Always pass `--base-path`. `--dev` on its own implies `--tmp`, which deletes the whole chain (blocks, transfers,
> balances) every time the node stops.

## Live Site (GitHub Pages)

https://qtmcoin.github.io/qtmcoin-explorer/ — deployed by `.github/workflows/deploy.yml` on every push to `main`,
the same way as the [documentation portal](https://qtmcoin.github.io/docs-site/).

The site is a static export with no backend: it runs in the visitor's browser and connects directly to a node over
WebSocket (default `ws://127.0.0.1:9944`, switchable in the header). Run a local node that accepts the page's origin:

```bash
qtmcoin-node --dev --base-path ./qtmcoin-data --rpc-cors all
```

Build the same static site locally:

```bash
STATIC_EXPORT=1 NEXT_PUBLIC_BASE_PATH=/qtmcoin-explorer npm run build   # output in ./out
```

Detail pages use query parameters (`/block/?id=42`, `/extrinsic/?id=42-1`, `/address/?id=…`) so every page can be
pre-rendered.

## Full Stack (Docker Compose, optional)

```bash
docker compose up -d --build     # postgres + indexer + explorer
open http://localhost:3000
```

The node runs outside Compose. Defaults assume it is on the host at port 9944. Override with environment variables:

| Variable              | Default                             | Used by                     |
|-----------------------|-------------------------------------|-----------------------------|
| `NODE_WS_URL`         | `ws://127.0.0.1:9944`               | browser → node              |
| `INDEXER_NODE_WS_URL` | `ws://host.docker.internal:9944`    | indexer container → node    |
| `PUBLIC_INDEXER_URL`  | `http://127.0.0.1:4000`             | browser → indexer           |
| `SITE_URL`            | `http://localhost:3000`             | canonical URLs, sitemap, OG |
| `EXPLORER_PORT` / `INDEXER_PORT` / `POSTGRES_PORT` | `3000` / `4000` / `5432` | host ports |
| `POSTGRES_PASSWORD`   | `qtmcoin`                           | database                    |
| `START_BLOCK`         | `0`                                 | first block to index        |

`NEXT_PUBLIC_*` values are baked in at build time — rebuild the `explorer` image after changing them.

## Indexer (without Docker)

```bash
cd indexer
npm install
DATABASE_URL=postgres://qtmcoin:qtmcoin@127.0.0.1:5432/qtmcoin_explorer \
RPC_URL=ws://127.0.0.1:9944 PORT=4000 npm run dev
```

Then run the frontend with `NEXT_PUBLIC_INDEXER_URL=http://127.0.0.1:4000 npm run dev`.

The schema is created automatically. The indexer backfills from `START_BLOCK`, follows new heads, and rolls back
orphaned blocks on reorgs (it re-checks the top `REORG_CHECK_DEPTH` blocks, default 32, on every new head).

### API

| Endpoint                                   | Description                                                   |
|--------------------------------------------|---------------------------------------------------------------|
| `GET /api/status`                          | Indexed height, chain height, lag                             |
| `GET /api/blocks?limit&before`             | Recent blocks                                                 |
| `GET /api/extrinsics/:hashOrBlock-Index`   | Extrinsic lookup                                              |
| `GET /api/accounts/:addr/extrinsics`       | Signed extrinsics by account (`limit`, `offset`)              |
| `GET /api/accounts/:addr/transfers`        | Balance transfers in/out (`limit`, `offset`)                  |
| `GET /api/mining?range=1h\|24h\|7d\|30d\|all` | Difficulty / block-time series + histogram                 |
| `GET /api/miners?range&limit`              | Leaderboard by blocks found                                   |
| `GET /api/miners/:addr`                    | Miner stats, daily blocks, reward history                     |
| `GET /api/search?q=`                       | Block number/hash, extrinsic hash, address, or full-text call |

## Configuration

See [`.env.example`](.env.example). The header's network selector switches between Mainnet, Testnet, Local Dev and a
custom RPC/indexer pair; the choice is remembered per browser.

## Features

- **Dashboard** — best block, avg block time, difficulty, miner reward, total issuance, latest transfers, latest blocks
  with per-block transfer value and miner reward
- **Mining** — difficulty and block-time charts (1H–All), block-time distribution, latest block reward, total issuance
- **Miners** — leaderboard and per-miner pages (blocks found per day, reward history)
- **Block** — PoW nonce and work hash, miner, block reward split (miner / dev fund), transfers, orphan detection
- **Extrinsic** — lookup by hash or `block-index`, args, fee, events, signature scheme and size
- **Account** — balances, transaction and transfer history
- **Search** — exact identifiers plus full-text search over calls
- Light/dark theme, mobile layout, per-page SEO metadata, Open Graph image

## Notes

- **Difficulty history** comes from sampling the node's `mining_getWork` RPC as each new head arrives, so it is only
  recorded while the indexer runs against a mining node. Blocks indexed by backfill have no difficulty.
- **Miner attribution** reads a `pow_` pre-runtime digest containing the miner's 32-byte account ID. Blocks without one
  show "Not recorded in block" and are excluded from the leaderboard.
- **All values are read from the chain.** Block rewards come from the runtime's `blockReward.BlockRewardMinted`
  event, transfers from `balances.Transfer` events, issuance from `balances.totalIssuance`. Nothing is computed from
  formulas or estimated; if the chain does not emit a reward event, the explorer shows "None minted".

## Tech Stack

- Next.js 16 + React 19 + Tailwind CSS 4
- @polkadot/api (Substrate RPC)
- Indexer: Node.js + TypeScript + PostgreSQL

## License

GPL-3.0-or-later

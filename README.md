# QTMCoin Explorer

Block explorer for the QTMCoin network. View blocks, transactions, and account balances in real-time.

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Requirements

A running QTMCoin node with WebSocket RPC enabled (default port 9944):

```bash
qtmcoin-node --dev
```

## Configuration

Set the node RPC endpoint via environment variable:

```bash
NEXT_PUBLIC_RPC_URL=ws://127.0.0.1:9944 npm run dev
```

For testnet or mainnet, point to the public RPC endpoint.

## Features

- **Dashboard** — Network stats, latest blocks with auto-refresh
- **Block Details** — Hash, parent, state root, extrinsics list with success/fail status
- **Account Lookup** — Balance (free, reserved, frozen), nonce
- **Search** — By block number, block hash, or account address
- **Block Navigation** — Previous/next block buttons

## Tech Stack

- Next.js 16 + React 19
- Tailwind CSS
- @polkadot/api (Substrate RPC)

## License

GPL-3.0-or-later

// Network + chain configuration shared by every page.
//
// Each network pairs a node RPC endpoint with an optional indexer API.
// Without an indexer the explorer still works (direct RPC), but features
// that need history — extrinsic lookup by hash, account history, difficulty
// history, miner stats, full-text search — are disabled.

export type NetworkId = "mainnet" | "testnet" | "local" | "custom";

export interface NetworkConfig {
  id: NetworkId;
  name: string;
  rpcUrl: string;
  indexerUrl: string | null;
}

const env = (v: string | undefined): string | null => (v && v.trim() ? v.trim() : null);

export const NETWORKS: Record<Exclude<NetworkId, "custom">, NetworkConfig> = {
  mainnet: {
    id: "mainnet",
    name: "Mainnet",
    rpcUrl: env(process.env.NEXT_PUBLIC_MAINNET_RPC_URL) ?? "wss://rpc.qtmcoin.com",
    indexerUrl: env(process.env.NEXT_PUBLIC_MAINNET_INDEXER_URL),
  },
  testnet: {
    id: "testnet",
    name: "Testnet",
    rpcUrl: env(process.env.NEXT_PUBLIC_TESTNET_RPC_URL) ?? "wss://testnet.qtmcoin.com",
    indexerUrl: env(process.env.NEXT_PUBLIC_TESTNET_INDEXER_URL),
  },
  local: {
    id: "local",
    name: "Local Dev",
    // NEXT_PUBLIC_RPC_URL kept for backward compatibility with the original config.
    rpcUrl: env(process.env.NEXT_PUBLIC_RPC_URL) ?? "ws://127.0.0.1:9944",
    indexerUrl: env(process.env.NEXT_PUBLIC_INDEXER_URL),
  },
};

export const DEFAULT_NETWORK: NetworkId =
  (env(process.env.NEXT_PUBLIC_DEFAULT_NETWORK) as NetworkId | null) ?? "local";

// ----- Chain constants (mirror qtmcoin/runtime/src/lib.rs) -----

/** Fallback when the chain spec does not set `tokenDecimals`. Runtime: TOKEN_DECIMALS = 12. */
export const FALLBACK_DECIMALS = 12;
/** Fallback when the chain spec does not set `tokenSymbol`. */
export const FALLBACK_SYMBOL = env(process.env.NEXT_PUBLIC_TOKEN_SYMBOL) ?? "QTC";

export const TARGET_BLOCK_TIME_SECS = 30;
export const DIFFICULTY_ADJUSTMENT_PERIOD = 720;

"use client";

import { useEffect, useState } from "react";
import { getChainInfo, getLatestBlocks, BlockSummary } from "@/lib/api";

interface ChainInfo {
  chain: string;
  nodeName: string;
  nodeVersion: string;
  bestBlock: number;
  peers: number;
  isSyncing: boolean;
}

export default function Home() {
  const [info, setInfo] = useState<ChainInfo | null>(null);
  const [blocks, setBlocks] = useState<BlockSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [chainInfo, latestBlocks] = await Promise.all([
          getChainInfo(),
          getLatestBlocks(20),
        ]);
        if (!cancelled) {
          setInfo(chainInfo);
          setBlocks(latestBlocks);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) {
          setError(
            "Cannot connect to node. Make sure qtmcoin-node is running."
          );
        }
      }
    }

    load();
    const interval = setInterval(load, 6000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  if (error) {
    return (
      <div className="card text-center py-12">
        <p className="text-red-400 text-lg mb-2">Connection Error</p>
        <p className="text-[var(--text-secondary)]">{error}</p>
        <p className="text-[var(--text-secondary)] text-sm mt-4">
          RPC endpoint:{" "}
          <code>{process.env.NEXT_PUBLIC_RPC_URL || "ws://127.0.0.1:9944"}</code>
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Network Stats */}
      {info && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          <StatCard label="Best Block" value={`#${info.bestBlock.toLocaleString()}`} />
          <StatCard label="Peers" value={info.peers.toString()} />
          <StatCard
            label="Status"
            value={info.isSyncing ? "Syncing" : "Synced"}
          />
          <StatCard label="Node" value={`${info.nodeName} v${info.nodeVersion}`} />
        </div>
      )}

      {/* Latest Blocks */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">Latest Blocks</h2>
        {blocks.length === 0 ? (
          <p className="text-[var(--text-secondary)] py-8 text-center">
            Loading blocks...
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Block</th>
                  <th>Hash</th>
                  <th>Extrinsics</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {blocks.map((b) => (
                  <tr key={b.number}>
                    <td>
                      <a href={`/block/${b.number}`}>
                        #{b.number.toLocaleString()}
                      </a>
                    </td>
                    <td className="hash">
                      <a href={`/block/${b.hash}`}>
                        {b.hash.slice(0, 18)}...{b.hash.slice(-6)}
                      </a>
                    </td>
                    <td>{b.extrinsicCount}</td>
                    <td className="text-[var(--text-secondary)]">
                      {b.timestamp
                        ? formatTime(b.timestamp)
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="card">
      <p className="text-[var(--text-secondary)] text-xs uppercase tracking-wider mb-1">
        {label}
      </p>
      <p className="text-lg font-semibold">{value}</p>
    </div>
  );
}

function formatTime(ms: number): string {
  const diff = Date.now() - ms;
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3600_000) return `${Math.floor(diff / 60_000)}m ago`;
  return new Date(ms).toLocaleString();
}

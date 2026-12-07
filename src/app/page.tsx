"use client";

import Link from "next/link";
import { getChainInfo, getLatestBlocks, getMiningWork } from "@/lib/api";
import { blockReward } from "@/lib/emission";
import { formatBalance, formatDuration, formatHashrate, formatNumber, formatSI, relativeTime, shortHash } from "@/lib/format";
import { useNetwork } from "@/components/Providers";
import { Card, ErrorState, HashLink, StatCard, usePolling } from "@/components/ui";

export default function Home() {
  const { network } = useNetwork();
  const rpc = network.rpcUrl;

  const { data, error } = usePolling(
    async () => {
      const [info, blocks, work] = await Promise.all([getChainInfo(rpc), getLatestBlocks(rpc, 20), getMiningWork(rpc)]);
      return { info, blocks, work };
    },
    6000,
    [rpc]
  );

  if (error && !data) {
    return (
      <ErrorState title="Cannot connect to node">
        <p>Make sure a QTMCoin node is running and reachable.</p>
        <p className="mt-3">
          RPC endpoint: <code>{rpc}</code>
        </p>
      </ErrorState>
    );
  }

  const info = data?.info;
  const blocks = data?.blocks ?? [];
  const timed = blocks.filter((b) => b.timestamp !== null);
  const avgBlockTime =
    timed.length > 1
      ? (timed[0].timestamp! - timed[timed.length - 1].timestamp!) / 1000 / (timed[0].number - timed[timed.length - 1].number)
      : null;
  const difficulty = data?.work ? Number(data.work.difficulty) : null;
  const hashrate = difficulty !== null && avgBlockTime ? difficulty / avgBlockTime : null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Best Block" value={info ? `#${formatNumber(info.bestBlock)}` : "…"} sub={info?.chain} />
        <StatCard
          label="Avg Block Time"
          value={avgBlockTime !== null ? formatDuration(avgBlockTime) : "…"}
          sub="last 20 blocks · target 30s"
        />
        <StatCard
          label="Difficulty"
          value={difficulty !== null ? formatSI(difficulty) : "—"}
          sub={!data ? undefined : difficulty !== null ? "current template" : "node not mining"}
        />
        <StatCard
          label="Est. Hashrate"
          value={hashrate !== null ? formatHashrate(hashrate) : "—"}
          sub="difficulty ÷ block time"
        />
        <StatCard
          label="Block Subsidy"
          value={info ? formatBalance(blockReward(info.bestBlock + 1), 4) : "…"}
          sub={<Link href="/mining#emission">emission schedule →</Link>}
        />
        <StatCard label="Total Issuance" value={info ? formatBalance(info.totalIssuance, 2) : "…"} sub="on-chain" />
        <StatCard
          label="Peers"
          value={info ? info.peers.toString() : "…"}
          sub={info ? (info.isSyncing ? "syncing" : "synced") : undefined}
        />
        <StatCard label="Node" value={info ? info.nodeName : "…"} sub={info ? `v${info.nodeVersion} · spec ${info.specVersion}` : undefined} />
      </div>

      <Card title="Latest Blocks" action={<Link href="/mining" className="text-sm">Mining dashboard →</Link>}>
        {blocks.length === 0 ? (
          <p className="text-muted py-8 text-center">Loading blocks…</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th>Block</th>
                  <th>Hash</th>
                  <th className="num">Extrinsics</th>
                  <th>Miner</th>
                  <th className="num">Nonce</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {blocks.map((b) => (
                  <tr key={b.hash}>
                    <td>
                      <Link href={`/block/${b.number}`}>#{formatNumber(b.number)}</Link>
                    </td>
                    <td>
                      <HashLink href={`/block/${b.hash}`} hash={b.hash} />
                    </td>
                    <td className="num">{b.extrinsicCount}</td>
                    <td>
                      {b.author ? (
                        <Link href={`/miner/${b.author}`} className="hash">
                          {shortHash(b.author, 6, 6)}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="num mono text-xs">{b.seal ? shortHash(b.seal.nonce, 8, 4) : "—"}</td>
                    <td className="text-muted">{relativeTime(b.timestamp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

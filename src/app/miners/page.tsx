"use client";

import Link from "next/link";
import { useState } from "react";
import { formatBalance, formatNumber } from "@/lib/format";
import { indexer, type Range } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { Card, IndexerRequired, Loading, PageTitle, RangeTabs, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";

export default function MinersPage() {
  const { network } = useNetwork();
  const idx = network.indexerUrl;
  const [range, setRange] = useState<Range>("7d");
  const { data, error, loading } = usePolling(async () => (idx ? indexer.miners(idx, range, 50) : null), 30_000, [idx, range]);

  return (
    <div className="space-y-6">
      <PageTitle sub="Ranked by blocks found">Top Miners</PageTitle>
      {!idx ? (
        <IndexerRequired feature="The miner leaderboard" />
      ) : (
        <Card title="Leaderboard" action={<RangeTabs value={range} onChange={setRange} />}>
          {error && <p className="text-[var(--danger)] text-sm mb-3">Indexer error: {error}</p>}
          {loading && !data ? (
            <Loading />
          ) : data && data.attributed === 0 ? (
            <div className="notice">
              {data.total === 0
                ? "No blocks indexed in this range yet."
                : `None of the ${formatNumber(data.total)} blocks in this range carry a miner address, so blocks cannot be attributed to miners on this network.`}
            </div>
          ) : data ? (
            <>
              <p className="text-muted text-sm mb-3">
                {formatNumber(data.attributed)} of {formatNumber(data.total)} blocks attributed to a miner.
              </p>
              <div className="overflow-x-auto -mx-2">
                <table>
                  <thead>
                    <tr>
                      <th className="num">Rank</th>
                      <th>Miner</th>
                      <th className="num">Blocks</th>
                      <th className="num">Share</th>
                      <th className="num">Miner Rewards</th>
                      <th>Last Block</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.miners.map((m, i) => (
                      <tr key={m.address}>
                        <td className="num">{i + 1}</td>
                        <td>
                          <Link href={routes.miner(m.address)} className="hash">
                            {m.address}
                          </Link>
                        </td>
                        <td className="num">{formatNumber(m.blocks)}</td>
                        <td className="num">{((m.blocks / data.attributed) * 100).toFixed(2)}%</td>
                        <td className="num">{formatBalance(m.rewards, 2)}</td>
                        <td>
                          <Link href={routes.block(m.last_block)}>#{formatNumber(m.last_block)}</Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </Card>
      )}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { getBlockRange, getChainInfo, getMiningWork } from "@/lib/api";
import { TARGET_BLOCK_TIME_SECS } from "@/lib/config";
import {
  HALVING_INTERVAL,
  blockReward,
  blocksUntilNextHalving,
  cumulativeEmission,
  emissionCurve,
  halvingEpoch,
} from "@/lib/emission";
import {
  balanceToNumber,
  formatBalance,
  formatDuration,
  formatHashrate,
  formatNumber,
  formatSI,
  tokenSymbol,
} from "@/lib/format";
import { indexer, type MiningStats, type Range } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { BarChart, DataTable, LineChart, type Bar } from "@/components/charts";
import { Card, ErrorState, IndexerRequired, PageTitle, RangeTabs, StatCard, usePolling } from "@/components/ui";

const SECS_PER_YEAR = 365.25 * 86400;
const BLOCKS_PER_YEAR = SECS_PER_YEAR / TARGET_BLOCK_TIME_SECS;

export default function MiningPage() {
  const { network } = useNetwork();
  const rpc = network.rpcUrl;
  const idx = network.indexerUrl;
  const [range, setRange] = useState<Range>("24h");

  const live = usePolling(
    async () => {
      const [info, work] = await Promise.all([getChainInfo(rpc), getMiningWork(rpc)]);
      return { info, work };
    },
    10_000,
    [rpc]
  );

  const stats = usePolling<MiningStats | null>(async () => (idx ? indexer.mining(idx, range) : null), 30_000, [idx, range]);

  // RPC fallback: block-time distribution from the most recent blocks.
  const recent = usePolling(
    async () => {
      if (idx) return null;
      const best = (await getChainInfo(rpc)).bestBlock;
      return getBlockRange(rpc, best - 199, best);
    },
    30_000,
    [rpc, idx]
  );

  const histogram: Bar[] = useMemo(() => {
    const target = Math.floor(TARGET_BLOCK_TIME_SECS / 10);
    if (stats.data) {
      return stats.data.histogram.map((h, i) => ({
        label: h.toSecs === null ? `${h.fromSecs}s+` : `${h.fromSecs}s`,
        value: h.count,
        note: i === target ? "target" : undefined,
      }));
    }
    const blocks = recent.data;
    if (!blocks) return [];
    const bins = new Array(13).fill(0);
    for (let i = 0; i < blocks.length - 1; i++) {
      const a = blocks[i].timestamp;
      const b = blocks[i + 1].timestamp;
      if (a === null || b === null || a < b) continue;
      bins[Math.min(12, Math.floor((a - b) / 10_000))]++;
    }
    return bins.map((v, i) => ({ label: i === 12 ? "120s+" : `${i * 10}s`, value: v, note: i === target ? "target" : undefined }));
  }, [stats.data, recent.data]);

  if (live.error && !live.data) {
    return (
      <ErrorState title="Cannot connect to node">
        RPC endpoint: <code>{rpc}</code>
      </ErrorState>
    );
  }

  const info = live.data?.info;
  const difficulty = live.data?.work ? Number(live.data.work.difficulty) : null;
  const summary = stats.data?.summary;
  const rb = (recent.data ?? []).filter((b) => b.timestamp !== null).slice(0, 101);
  const rpcAvg =
    rb.length > 1 ? (rb[0].timestamp! - rb[rb.length - 1].timestamp!) / 1000 / (rb[0].number - rb[rb.length - 1].number) : null;
  const avgBlockTime = summary?.avgBlockTime100 ?? rpcAvg;
  const hashrate = summary?.hashrate ?? (difficulty !== null && avgBlockTime ? difficulty / avgBlockTime : null);
  const series = stats.data?.series ?? [];
  const histTotal = histogram.reduce((s, b) => s + b.value, 0);
  const fmtTime = (ms: number) => {
    const d = new Date(ms);
    return range === "1h" || range === "24h"
      ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      : d.toLocaleDateString([], { month: "short", day: "numeric" });
  };
  const fmtTimeLong = (ms: number) => new Date(ms).toLocaleString();

  return (
    <div className="space-y-6">
      <PageTitle sub="Proof-of-work network health, difficulty and emission">Mining</PageTitle>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Est. Hashrate"
          value={hashrate !== null ? formatHashrate(hashrate) : "—"}
          sub={avgBlockTime !== null ? "last 100 blocks" : "needs block-time data"}
        />
        <StatCard
          label="Difficulty"
          value={difficulty !== null ? formatSI(difficulty) : summary?.difficulty ? formatSI(Number(summary.difficulty)) : "—"}
          sub={!live.data ? undefined : difficulty !== null ? "current template" : summary?.difficulty ? "last indexed block" : "node not mining"}
        />
        <StatCard
          label="Avg Block Time"
          value={avgBlockTime !== null ? formatDuration(avgBlockTime) : "—"}
          sub={`target ${TARGET_BLOCK_TIME_SECS}s`}
        />
        <StatCard label="Best Block" value={info ? `#${formatNumber(info.bestBlock)}` : "…"} sub={info?.chain} />
      </div>

      {idx ? (
        <>
          <div className="flex justify-end">
            <RangeTabs value={range} onChange={setRange} />
          </div>
          {stats.error && <p className="text-[var(--danger)] text-sm">Indexer error: {stats.error}</p>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title="Estimated Hashrate">
              <LineChart
                ariaLabel="Estimated network hashrate over time"
                points={series.filter((p) => p.timestamp !== null).map((p) => ({ x: p.timestamp!, y: p.hashrate }))}
                formatX={fmtTime}
                tooltipX={fmtTimeLong}
                formatY={formatHashrate}
              />
              <DataTable
                columns={["Blocks", "Time", "Hashrate"]}
                rows={series.map((p) => [
                  `#${p.fromBlock}–#${p.toBlock}`,
                  p.timestamp ? fmtTimeLong(p.timestamp) : "—",
                  p.hashrate !== null ? formatHashrate(p.hashrate) : "—",
                ])}
              />
            </Card>
            <Card title="Difficulty">
              <LineChart
                ariaLabel="Mining difficulty over time"
                points={series.filter((p) => p.timestamp !== null).map((p) => ({ x: p.timestamp!, y: p.difficulty }))}
                formatX={fmtTime}
                tooltipX={fmtTimeLong}
                formatY={(v) => formatSI(v)}
              />
              <DataTable
                columns={["Blocks", "Time", "Difficulty"]}
                rows={series.map((p) => [
                  `#${p.fromBlock}–#${p.toBlock}`,
                  p.timestamp ? fmtTimeLong(p.timestamp) : "—",
                  p.difficulty !== null ? formatSI(p.difficulty) : "—",
                ])}
              />
            </Card>
            <Card title="Average Block Time">
              <LineChart
                ariaLabel="Average block time over time"
                points={series.filter((p) => p.timestamp !== null).map((p) => ({ x: p.timestamp!, y: p.avgBlockTime }))}
                formatX={fmtTime}
                tooltipX={fmtTimeLong}
                formatY={(v) => `${v.toFixed(v < 10 ? 1 : 0)}s`}
              />
            </Card>
            <Card title="Block Time Distribution" action={<span className="text-muted text-xs">{formatNumber(histTotal)} intervals</span>}>
              <BarChart
                ariaLabel="Distribution of time between consecutive blocks"
                bars={histogram}
                formatValue={(v) => formatSI(v, 0)}
                tooltip={(b) => `${b.label}: ${formatNumber(b.value)} blocks (${histTotal ? ((b.value / histTotal) * 100).toFixed(1) : 0}%)`}
              />
              <DataTable columns={["Interval", "Blocks"]} rows={histogram.map((b) => [b.label, b.value])} />
            </Card>
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card title="Block Time Distribution" action={<span className="text-muted text-xs">last 200 blocks</span>}>
            {recent.data ? (
              <BarChart
                ariaLabel="Distribution of time between consecutive blocks"
                bars={histogram}
                formatValue={(v) => formatSI(v, 0)}
                tooltip={(b) => `${b.label}: ${b.value} blocks (${histTotal ? ((b.value / histTotal) * 100).toFixed(1) : 0}%)`}
              />
            ) : (
              <p className="text-muted text-center py-16">Loading recent blocks…</p>
            )}
          </Card>
          <Card title="Hashrate & Difficulty History">
            <IndexerRequired feature="Historical hashrate and difficulty charts" />
          </Card>
        </div>
      )}

      <EmissionSection bestBlock={info?.bestBlock ?? null} totalIssuance={info?.totalIssuance ?? null} />
    </div>
  );
}

function EmissionSection({ bestBlock, totalIssuance }: { bestBlock: number | null; totalIssuance: string | null }) {
  const horizon = Math.round(BLOCKS_PER_YEAR * 40);
  const curve = useMemo(() => emissionCurve(horizon, 160), [horizon]);
  if (bestBlock === null) return null;

  const next = bestBlock + 1;
  const untilHalving = blocksUntilNextHalving(next);
  const nextReward = blockReward(next + untilHalving);
  const scheduled = cumulativeEmission(bestBlock);

  return (
    <section id="emission" className="space-y-4 scroll-mt-6">
      <h2 className="text-lg font-semibold pt-2">Emission</h2>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Current Subsidy" value={formatBalance(blockReward(next), 4)} sub={`epoch ${halvingEpoch(next)} · per block`} />
        <StatCard
          label="Next Halving"
          value={`${formatNumber(untilHalving)} blocks`}
          sub={`≈ ${formatDuration(untilHalving * TARGET_BLOCK_TIME_SECS)} · then ${formatBalance(nextReward, 4)}`}
        />
        <StatCard label="Total Issuance" value={totalIssuance ? formatBalance(totalIssuance, 2) : "—"} sub="on-chain balances" />
        <StatCard label="Scheduled Emission" value={formatBalance(scheduled, 2)} sub={`blocks 1–${formatNumber(bestBlock)}`} />
      </div>
      <Card title={`Projected Supply (${tokenSymbol()})`} action={<span className="text-muted text-xs">halving every {formatNumber(HALVING_INTERVAL)} blocks, then tail emission</span>}>
        <LineChart
          ariaLabel="Projected cumulative supply over 40 years"
          height={260}
          points={curve.map((p) => ({ x: p.block / BLOCKS_PER_YEAR, y: balanceToNumber(p.supply) }))}
          formatX={(y) => `Year ${Math.round(y)}`}
          tooltipX={(y) => `Year ${y.toFixed(1)} (block ${formatNumber(Math.round(y * BLOCKS_PER_YEAR))})`}
          formatY={(v) => formatSI(v)}
          marker={{ x: bestBlock / BLOCKS_PER_YEAR, label: "Now" }}
        />
        <DataTable
          columns={["Year", "Block", `Supply (${tokenSymbol()})`]}
          rows={curve
            .filter((_, i) => i % 4 === 0)
            .map((p) => [(p.block / BLOCKS_PER_YEAR).toFixed(1), formatNumber(p.block), formatBalance(p.supply, 0, false)])}
        />
      </Card>
    </section>
  );
}

"use client";

import { useMemo, useState } from "react";
import { getBlockRange, getChainInfo, getLatestBlocks, getMiningWork } from "@/lib/api";
import { TARGET_BLOCK_TIME_SECS } from "@/lib/config";
import { formatBalance, formatDuration, formatNumber, formatSI } from "@/lib/format";
import { indexer, type MiningStats, type Range } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { BarChart, DataTable, LineChart, type Bar } from "@/components/charts";
import { Card, ErrorState, IndexerRequired, PageTitle, RangeTabs, StatCard, usePolling } from "@/components/ui";

export default function MiningPage() {
  const { network } = useNetwork();
  const rpc = network.rpcUrl;
  const idx = network.indexerUrl;
  const [range, setRange] = useState<Range>("24h");

  const live = usePolling(
    async () => {
      const [info, work, [top]] = await Promise.all([getChainInfo(rpc), getMiningWork(rpc), getLatestBlocks(rpc, 1)]);
      const latest = { block: top?.number ?? info.bestBlock, reward: top?.activity?.reward ?? null };
      return { info, work, latest };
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
      <PageTitle sub="Proof-of-work data read from the chain: difficulty, block times, rewards and issuance">Mining</PageTitle>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard
          label="Miner Reward"
          value={!live.data ? "…" : live.data.latest.reward ? formatBalance(live.data.latest.reward.miner, 4) : "None"}
          sub={
            !live.data
              ? undefined
              : live.data.latest.reward
                ? `+ ${formatBalance(live.data.latest.reward.dev, 4)} dev fund · block #${formatNumber(live.data.latest.block)}`
                : "not minted in latest block"
          }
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
          <Card title="Difficulty History">
            <IndexerRequired feature="Historical difficulty chart" />
          </Card>
        </div>
      )}

      <section className="space-y-4">
        <h2 className="text-lg font-semibold pt-2">Supply</h2>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <StatCard
            label="Total Issuance"
            value={info ? formatBalance(info.totalIssuance, 2) : "…"}
            sub="balances.totalIssuance"
          />
          <StatCard
            label="Latest Block Reward"
            value={
              !live.data
                ? "…"
                : live.data.latest.reward
                  ? formatBalance(BigInt(live.data.latest.reward.miner) + BigInt(live.data.latest.reward.dev), 4)
                  : "None"
            }
            sub={
              !live.data
                ? undefined
                : live.data.latest.reward
                  ? `blockReward event · #${formatNumber(live.data.latest.block)}`
                  : `not minted in block #${formatNumber(live.data.latest.block)}`
            }
          />
        </div>
      </section>
    </div>
  );
}

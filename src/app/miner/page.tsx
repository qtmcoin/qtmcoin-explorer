"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useState } from "react";
import { formatBalance, formatNumber, formatSI, relativeTime } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { BarChart, DataTable } from "@/components/charts";
import { Card, CopyButton, ErrorState, Field, HashLink, IndexerRequired, Loading, PageTitle, Pager, StatCard, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";

const LIMIT = 25;

function MinerPageContent() {
  const address = useSearchParams().get("id")?.trim() ?? "";
  const { network } = useNetwork();
  const idx = network.indexerUrl;
  const [offset, setOffset] = useState(0);
  const { data, error, loading } = usePolling(
    async () => (idx ? indexer.miner(idx, address, offset, LIMIT) : null),
    30_000,
    [idx, address, offset]
  );

  if (!idx) {
    return (
      <div className="space-y-6">
        <PageTitle>Miner</PageTitle>
        <IndexerRequired feature="Miner statistics" />
      </div>
    );
  }
  if (error && !data) return <ErrorState title="Could not load miner">{error}</ErrorState>;
  if (loading && !data) return <Loading />;
  if (!data) return null;

  const days = data.daily.map((d) => ({
    label: new Date(d.day).toLocaleDateString([], { month: "short", day: "numeric" }),
    value: d.blocks,
    rewards: d.rewards,
  }));

  return (
    <div className="space-y-6">
      <PageTitle>Miner</PageTitle>
      <Card>
        <dl>
          <Field label="Address">
            <span className="hash">{data.address}</span>
            <CopyButton text={data.address} />
          </Field>
          <Field label="Account">
            <Link href={routes.address(data.address)}>View balance & transactions →</Link>
          </Field>
        </dl>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Blocks Found" value={formatNumber(data.blocks)} />
        <StatCard label="Miner Rewards" value={data.rewards ? formatBalance(data.rewards, 2) : "—"} sub="miner share, from blockReward events" />
        <StatCard
          label="First Block"
          value={data.first_block !== null ? <Link href={routes.block(data.first_block)}>#{formatNumber(data.first_block)}</Link> : "—"}
        />
        <StatCard
          label="Latest Block"
          value={data.last_block !== null ? <Link href={routes.block(data.last_block)}>#{formatNumber(data.last_block)}</Link> : "—"}
        />
      </div>

      {days.length > 0 && (
        <Card title="Blocks Found per Day" action={<span className="text-muted text-xs">last {days.length} active days</span>}>
          <BarChart
            ariaLabel="Blocks found per day by this miner"
            bars={days}
            formatValue={(v) => formatSI(v, 0)}
            tooltip={(b) => `${b.label}: ${formatNumber(b.value)} blocks`}
          />
          <DataTable
            columns={["Day", "Blocks", "Miner Rewards"]}
            rows={days.map((d) => [d.label, d.value, formatBalance(d.rewards, 4)])}
          />
        </Card>
      )}

      <Card title="Reward History">
        {data.blocksList.length === 0 ? (
          <p className="text-muted text-center py-8">No blocks found by this address.</p>
        ) : (
          <>
            <div className="overflow-x-auto -mx-2">
              <table>
                <thead>
                  <tr>
                    <th>Block</th>
                    <th>Hash</th>
                    <th className="num">Extrinsics</th>
                    <th className="num">Difficulty</th>
                    <th className="num">Miner Reward</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.blocksList.map((b) => (
                    <tr key={b.number}>
                      <td>
                        <Link href={routes.block(b.number)}>#{formatNumber(b.number)}</Link>
                      </td>
                      <td>
                        <HashLink href={routes.block(b.hash)} hash={b.hash} />
                      </td>
                      <td className="num">{b.extrinsic_count}</td>
                      <td className="num">{b.difficulty ? formatSI(Number(b.difficulty)) : "—"}</td>
                      <td className="num">{formatBalance(b.reward, 4)}</td>
                      <td className="text-muted">{relativeTime(b.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager offset={offset} limit={LIMIT} total={data.blocks} onChange={setOffset} />
          </>
        )}
      </Card>
    </div>
  );
}

export default function MinerPage() {
  return (
    <Suspense fallback={<Loading />}>
      <MinerPageContent />
    </Suspense>
  );
}

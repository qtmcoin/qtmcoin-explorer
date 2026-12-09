"use client";

import Link from "next/link";
import { getChainInfo, getLatestBlocks, getMiningWork, getRecentTransfers } from "@/lib/api";
import { formatBalance, formatDuration, formatNumber, formatSI, relativeTime, shortHash } from "@/lib/format";
import { useNetwork } from "@/components/Providers";
import { Card, ErrorState, HashLink, StatCard, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";

/** How many recent blocks the dashboard scans for transfers (no indexer needed). */
const TRANSFER_DEPTH = 200;

export default function Home() {
  const { network } = useNetwork();
  const rpc = network.rpcUrl;

  const { data, error } = usePolling(
    async () => {
      const [info, blocks, work] = await Promise.all([getChainInfo(rpc), getLatestBlocks(rpc, 20), getMiningWork(rpc)]);
      // The reward card reads the same block as the table's first row, so they always agree.
      const top = blocks[0];
      const latest = { block: top?.number ?? info.bestBlock, reward: top?.activity?.reward ?? null, known: !!top?.activity };
      return { info, blocks, work, latest };
    },
    6000,
    [rpc]
  );

  const transfers = usePolling(() => getRecentTransfers(rpc, TRANSFER_DEPTH, 10), 12_000, [rpc]);

  if (error && !data) {
    return (
      <ErrorState title="Cannot connect to node">
        <p>
          This explorer runs entirely in your browser and reads directly from a QTMCoin node at <code>{rpc}</code>.
        </p>
        <p className="mt-3">Start a local node that accepts connections from this page:</p>
        <pre className="hash text-left inline-block mt-2 px-3 py-2 rounded-md bg-[var(--bg-primary)]">
          qtmcoin-node --dev --base-path ./qtmcoin-data --rpc-cors all
        </pre>
        <p className="mt-3">
          If your browser asks whether this site may access devices on your local network, choose <strong>Allow</strong>.
        </p>
        <p className="mt-3">Or choose another network / a custom RPC endpoint in the header.</p>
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
          label="Miner Reward"
          value={
            !data ? "…" : data.latest.reward ? formatBalance(data.latest.reward.miner, 4) : data.latest.known ? "None" : "—"
          }
          sub={
            !data ? undefined : data.latest.reward ? (
              `+ ${formatBalance(data.latest.reward.dev, 4)} dev fund · block #${formatNumber(data.latest.block)}`
            ) : (
              data.latest.known ? "not minted in latest block" : "events unavailable"
            )
          }
        />
        <StatCard label="Total Issuance" value={info ? formatBalance(info.totalIssuance, 2) : "…"} sub="on-chain" />
        <StatCard
          label="Peers"
          value={info ? info.peers.toString() : "…"}
          sub={info ? (info.isSyncing ? "syncing" : "synced") : undefined}
        />
        <StatCard label="Node" value={info ? info.nodeName : "…"} sub={info ? `v${info.nodeVersion} · spec ${info.specVersion}` : undefined} />
      </div>

      <Card
        title="Latest Transfers"
        action={<span className="text-muted text-xs">last {TRANSFER_DEPTH} blocks</span>}
      >
        {!transfers.data ? (
          <p className="text-muted py-6 text-center">{transfers.error ? "Could not load transfers" : "Loading transfers…"}</p>
        ) : transfers.data.length === 0 ? (
          <p className="text-muted py-6 text-center">No transfers in the last {TRANSFER_DEPTH} blocks.</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th>Extrinsic</th>
                  <th>From</th>
                  <th>To</th>
                  <th className="num">Amount</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {transfers.data.map((t, i) => (
                  <tr key={`${t.block}-${t.extrinsicIndex}-${i}`}>
                    <td>
                      <Link href={t.extrinsicIndex !== null ? routes.extrinsic(`${t.block}-${t.extrinsicIndex}`) : routes.block(t.block)}>
                        {t.extrinsicIndex !== null ? `${t.block}-${t.extrinsicIndex}` : `#${t.block}`}
                      </Link>
                    </td>
                    <td>
                      <Link href={routes.address(t.from)} className="hash">
                        {shortHash(t.from, 8, 6)}
                      </Link>
                    </td>
                    <td>
                      <Link href={routes.address(t.to)} className="hash">
                        {shortHash(t.to, 8, 6)}
                      </Link>
                    </td>
                    <td className="num font-semibold">{formatBalance(t.amount)}</td>
                    <td className="text-muted">{relativeTime(t.timestamp)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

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
                  <th className="num">Transfers</th>
                  <th>Miner</th>
                  <th className="num">Miner Reward</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {blocks.map((b) =>
                  b.number === 0 ? (
                    <tr key={b.hash}>
                      <td>
                        <Link href={routes.block(0)}>#0</Link>
                      </td>
                      <td>
                        <HashLink href={routes.block(b.hash)} hash={b.hash} />
                      </td>
                      <td colSpan={5} className="text-muted">
                        <span className="badge badge-info mr-2">Genesis</span>
                        First block, created when the chain starts — it has no transactions, miner or reward.
                      </td>
                    </tr>
                  ) : (
                  <tr key={b.hash}>
                    <td>
                      <Link href={routes.block(b.number)}>#{formatNumber(b.number)}</Link>
                    </td>
                    <td>
                      <HashLink href={routes.block(b.hash)} hash={b.hash} />
                    </td>
                    <td className="num">{b.extrinsicCount}</td>
                    <td className="num">
                      {b.activity && b.activity.transferCount > 0 ? (
                        <Link href={routes.block(b.number)}>
                          {formatBalance(b.activity.transferTotal)}
                          {b.activity.transferCount > 1 ? ` (${b.activity.transferCount})` : ""}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>
                      {b.author ? (
                        <Link href={routes.miner(b.author)} className="hash">
                          {shortHash(b.author, 6, 6)}
                        </Link>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="num">
                      {b.activity?.reward ? (
                        <span title={`miner ${formatBalance(b.activity.reward.miner, 12)} + dev fund ${formatBalance(b.activity.reward.dev, 12)}`}>
                          {formatBalance(b.activity.reward.miner, 4)}
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="text-muted">{relativeTime(b.timestamp)}</td>
                  </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { useState } from "react";
import { getAccountInfo, getRecentAccountActivity, isAddress } from "@/lib/api";
import { formatBalance, formatNumber, relativeTime, shortHash } from "@/lib/format";
import { indexer } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { Badge, Card, CopyButton, ErrorState, Loading, PageTitle, Pager, StatCard, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";

const LIMIT = 25;

function AddressPageContent() {
  const address = useSearchParams().get("id")?.trim() ?? "";
  const { network } = useNetwork();
  const valid = isAddress(address);

  const { data: account, error, loading } = usePolling(
    async () => (valid ? getAccountInfo(network.rpcUrl, address) : null),
    15_000,
    [network.rpcUrl, address]
  );

  if (!valid) {
    return (
      <ErrorState title="Invalid address">
        <code className="break-all">{address}</code> is not a valid account address.
      </ErrorState>
    );
  }
  if (loading && !account) return <Loading what="Loading account" />;
  if (error || !account) return <ErrorState title="Could not load account">{error ?? "Account query failed"}</ErrorState>;

  const total = BigInt(account.free) + BigInt(account.reserved);

  return (
    <div className="space-y-6">
      <PageTitle>Account</PageTitle>
      <Card>
        <p className="label mb-1">Address</p>
        <p>
          <span className="hash text-sm">{account.address}</span>
          <CopyButton text={account.address} />
        </p>
        <p className="text-sm mt-2">
          <Link href={routes.miner(account.address)}>Mining activity →</Link>
        </p>
      </Card>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard label="Total Balance" value={formatBalance(total)} />
        <StatCard label="Transferable" value={formatBalance(account.free)} sub={BigInt(account.frozen) > 0n ? `${formatBalance(account.frozen)} frozen` : undefined} />
        <StatCard label="Reserved" value={formatBalance(account.reserved)} />
        <StatCard label="Nonce" value={formatNumber(account.nonce)} sub="transactions sent" />
      </div>

      {network.indexerUrl ? (
        <History indexerUrl={network.indexerUrl} address={account.address} />
      ) : (
        <RecentTransfers rpcUrl={network.rpcUrl} address={account.address} />
      )}
    </div>
  );
}

const RECENT_DEPTH = 500;

/**
 * No indexer: show this account's on-chain activity in the most recent blocks —
 * transfers in/out and mining rewards — so the balance can be reconciled.
 */
function RecentTransfers({ rpcUrl, address }: { rpcUrl: string; address: string }) {
  const { data, error } = usePolling(() => getRecentAccountActivity(rpcUrl, address, RECENT_DEPTH), 15_000, [rpcUrl, address]);
  const rewards = data?.filter((a) => a.kind === "mining-reward") ?? [];
  const rewardTotal = rewards.reduce((s, a) => s + BigInt(a.amount), 0n);
  return (
    <Card
      title="Recent Activity"
      action={
        <span className="text-muted text-xs">
          last {RECENT_DEPTH} blocks
          {rewards.length > 0 && ` · ${rewards.length} mining rewards = ${formatBalance(rewardTotal)}`}
        </span>
      }
    >
      {!data ? (
        <p className="text-muted text-center py-8">{error ? `Could not load activity: ${error}` : "Scanning recent blocks…"}</p>
      ) : data.length === 0 ? (
        <p className="text-muted text-center py-8">No transfers or mining rewards in the last {RECENT_DEPTH} blocks.</p>
      ) : (
        <div className="overflow-x-auto -mx-2">
          <table>
            <thead>
              <tr>
                <th>Block</th>
                <th>Type</th>
                <th>Counterparty</th>
                <th className="num">Amount</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a, i) => {
                const incoming = a.kind !== "transfer-out";
                return (
                  <tr key={i}>
                    <td>
                      <Link href={a.extrinsicIndex !== null ? routes.extrinsic(`${a.block}-${a.extrinsicIndex}`) : routes.block(a.block)}>
                        {a.extrinsicIndex !== null ? `${a.block}-${a.extrinsicIndex}` : `#${a.block}`}
                      </Link>
                    </td>
                    <td>
                      {a.kind === "mining-reward" ? (
                        <span className="badge badge-info">Mining reward</span>
                      ) : (
                        <Badge ok={incoming}>{incoming ? "Transfer in" : "Transfer out"}</Badge>
                      )}
                    </td>
                    <td>
                      {a.counterparty ? (
                        <Link href={routes.address(a.counterparty)} className="hash">
                          {shortHash(a.counterparty, 8, 6)}
                        </Link>
                      ) : (
                        <span className="text-muted">block reward</span>
                      )}
                    </td>
                    <td className="num">
                      {incoming ? "+" : "−"}
                      {formatBalance(a.amount)}
                    </td>
                    <td className="text-muted">{relativeTime(a.timestamp)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-muted text-xs mt-3">
        Fees paid are not listed here. Full history needs the explorer indexer.
      </p>
    </Card>
  );
}

function History({ indexerUrl, address }: { indexerUrl: string; address: string }) {
  type Tab = "tx" | "transfers" | "rewards";
  const [tab, setTab] = useState<Tab>("tx");
  const [offset, setOffset] = useState(0);
  const switchTab = (t: Tab) => {
    setTab(t);
    setOffset(0);
  };

  const { data, error, loading } = usePolling(
    async () =>
      tab === "tx"
        ? { tab, ...(await indexer.accountExtrinsics(indexerUrl, address, offset, LIMIT)) }
        : tab === "transfers"
          ? { tab, ...(await indexer.accountTransfers(indexerUrl, address, offset, LIMIT)) }
          : await indexer.miner(indexerUrl, address, offset, LIMIT).then((m) => ({ tab, total: m.blocks, rewards: m.blocksList })),
    15_000,
    [indexerUrl, address, tab, offset]
  );

  return (
    <Card
      title={
        <span className="seg" role="tablist">
          <button role="tab" aria-selected={tab === "tx"} className={tab === "tx" ? "on" : ""} onClick={() => switchTab("tx")}>
            Transactions
          </button>
          <button
            role="tab"
            aria-selected={tab === "transfers"}
            className={tab === "transfers" ? "on" : ""}
            onClick={() => switchTab("transfers")}
          >
            Transfers
          </button>
          <button
            role="tab"
            aria-selected={tab === "rewards"}
            className={tab === "rewards" ? "on" : ""}
            onClick={() => switchTab("rewards")}
          >
            Mining rewards
          </button>
        </span>
      }
      action={data && data.tab === tab ? <span className="text-muted text-xs">{formatNumber(data.total)} total</span> : null}
    >
      {error && <p className="text-[var(--danger)] text-sm mb-3">Indexer error: {error}</p>}
      {(loading && !data) || !data || data.tab !== tab ? (
        <Loading />
      ) : data.total === 0 ? (
        <p className="text-muted text-center py-8">
          No {tab === "tx" ? "transactions" : tab === "transfers" ? "transfers" : "mining rewards"} found.
        </p>
      ) : (
        <>
          <div className="overflow-x-auto -mx-2">
            {"rewards" in data ? (
              <table>
                <thead>
                  <tr>
                    <th>Block</th>
                    <th className="num">Miner reward</th>
                    <th className="num">Dev fund share</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rewards.map((r) => (
                    <tr key={r.number}>
                      <td>
                        <Link href={routes.block(r.number)}>#{formatNumber(r.number)}</Link>
                      </td>
                      <td className="num">+{formatBalance(r.reward)}</td>
                      <td className="num text-muted">{formatBalance(r.dev_reward)}</td>
                      <td className="text-muted">{relativeTime(r.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : "extrinsics" in data ? (
              <table>
                <thead>
                  <tr>
                    <th>Extrinsic</th>
                    <th>Call</th>
                    <th className="num">Fee</th>
                    <th>Result</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.extrinsics.map((e) => (
                    <tr key={`${e.block_number}-${e.idx}`}>
                      <td>
                        <Link href={routes.extrinsic(`${e.block_number}-${e.idx}`)}>
                          {e.block_number}-{e.idx}
                        </Link>
                      </td>
                      <td>
                        <span className="badge badge-info">
                          {e.section}.{e.method}
                        </span>
                      </td>
                      <td className="num">{e.fee ? formatBalance(e.fee, 6) : "—"}</td>
                      <td>
                        <Badge ok={e.success}>{e.success ? "Success" : "Failed"}</Badge>
                      </td>
                      <td className="text-muted">{relativeTime(e.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>Block</th>
                    <th>Direction</th>
                    <th>Counterparty</th>
                    <th className="num">Amount</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {data.transfers.map((t, i) => {
                    const out = t.from_addr === address;
                    const other = out ? t.to_addr : t.from_addr;
                    return (
                      <tr key={i}>
                        <td>
                          <Link href={t.extrinsic_idx !== null ? routes.extrinsic(`${t.block_number}-${t.extrinsic_idx}`) : routes.block(t.block_number)}>
                            #{formatNumber(t.block_number)}
                          </Link>
                        </td>
                        <td>
                          <Badge ok={!out}>{out ? "Out" : "In"}</Badge>
                        </td>
                        <td>
                          <Link href={routes.address(other)} className="hash">
                            {shortHash(other, 8, 6)}
                          </Link>
                        </td>
                        <td className="num">
                          {out ? "−" : "+"}
                          {formatBalance(t.amount)}
                        </td>
                        <td className="text-muted">{relativeTime(t.timestamp)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          <Pager offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />
        </>
      )}
    </Card>
  );
}

export default function AddressPage() {
  return (
    <Suspense fallback={<Loading />}>
      <AddressPageContent />
    </Suspense>
  );
}

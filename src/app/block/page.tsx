"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { getBlock } from "@/lib/api";
import { formatBalance, formatNumber, relativeTime, shortHash } from "@/lib/format";
import { useNetwork } from "@/components/Providers";
import { Badge, Card, CopyButton, ErrorState, Field, HashLink, Loading, PageTitle, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";
import { downloadJson } from "@/lib/download";

function BlockPageContent() {
  const id = useSearchParams().get("id")?.trim() ?? "";
  const { network } = useNetwork();
  const { data, error, loading } = usePolling(() => getBlock(network.rpcUrl, id), 0, [network.rpcUrl, id]);

  if (loading) return <Loading what="Loading block" />;
  if (error || !data) {
    return (
      <ErrorState title="Block not found">
        No block matches <code>{id}</code> on this network.
      </ErrorState>
    );
  }

  const { block, extrinsics, events, canonical, reward } = data;

  const exportJson = () =>
    downloadJson(`qtmcoin-block-${block.number}.json`, {
      block,
      canonical,
      reward,
      extrinsics,
      events,
    });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PageTitle>
          Block #{formatNumber(block.number)}{" "}
          {!canonical && (
            <span className="badge badge-fail align-middle text-xs" title="Not on the current best chain">
              orphaned
            </span>
          )}
        </PageTitle>
        <div className="flex gap-2 mb-6">
          {block.number > 0 && (
            <Link href={routes.block(block.number - 1)} className="btn">
              ← Prev
            </Link>
          )}
          <Link href={routes.block(block.number + 1)} className="btn">
            Next →
          </Link>
          <button type="button" className="btn" onClick={exportJson} title="Download this block as JSON">
            Download JSON
          </button>
        </div>
      </div>

      <Card>
        <dl>
          <Field label="Block Hash">
            <span className="hash">{block.hash}</span>
            <CopyButton text={block.hash} />
          </Field>
          <Field label="Parent Hash">
            <HashLink href={routes.block(block.parentHash)} hash={block.parentHash} full />
          </Field>
          <Field label="Timestamp">
            {block.timestamp ? (
              <>
                {new Date(block.timestamp).toLocaleString()} <span className="text-muted">({relativeTime(block.timestamp)})</span>
              </>
            ) : (
              "—"
            )}
          </Field>
          <Field label="Miner">
            {block.author ? (
              <Link href={routes.miner(block.author)} className="hash">
                {block.author}
              </Link>
            ) : (
              <span className="text-muted">{block.number === 0 ? "None (genesis block)" : "Not recorded in block"}</span>
            )}
          </Field>
          <Field label="Block Reward">
            {reward ? (
              <>
                <span className="font-semibold">{formatBalance(BigInt(reward.miner) + BigInt(reward.dev), 4)}</span>
                <span className="text-muted">
                  {" "}
                  — {formatBalance(reward.miner, 4)} to miner · {formatBalance(reward.dev, 4)} to dev fund
                </span>
              </>
            ) : (
              <span className="text-muted">
                {block.number === 0 ? "None (genesis)" : "None minted in this block"}
              </span>
            )}
          </Field>
          <Field label="PoW Nonce">
            {block.seal ? (
              <span className="mono">
                {block.seal.nonce} <span className="text-muted">(0x{BigInt(block.seal.nonce).toString(16).padStart(16, "0")})</span>
              </span>
            ) : (
              <span className="text-muted">{block.number === 0 ? "Genesis (no seal)" : "—"}</span>
            )}
          </Field>
          <Field label="PoW Work Hash">{block.seal ? <span className="hash">{block.seal.work}</span> : "—"}</Field>
          <Field label="State Root">
            <span className="hash">{block.stateRoot}</span>
          </Field>
          <Field label="Extrinsics Root">
            <span className="hash">{block.extrinsicsRoot}</span>
          </Field>
        </dl>
      </Card>

      <Card
        title={`Extrinsics (${extrinsics.length})`}
        action={
          <span className="text-muted text-sm">
            {(() => {
              const ts = extrinsics.flatMap((e) => e.transfers);
              if (ts.length === 0) return "No transfers in this block";
              const total = ts.reduce((sum, t) => sum + BigInt(t.amount), 0n);
              return `${ts.length} transfer${ts.length > 1 ? "s" : ""} · ${formatBalance(total)} total`;
            })()}
          </span>
        }
      >
        {extrinsics.length === 0 ? (
          <p className="text-muted text-center py-6">No extrinsics</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Hash</th>
                  <th>Call</th>
                  <th>Signer</th>
                  <th className="num">Value</th>
                  <th>Signature</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {extrinsics.map((ext) => (
                  <tr key={ext.index}>
                    <td>
                      <Link href={routes.extrinsic(`${block.number}-${ext.index}`)}>
                        {block.number}-{ext.index}
                      </Link>
                    </td>
                    <td>
                      <HashLink href={routes.extrinsic(`${block.number}-${ext.index}`)} hash={ext.hash} />
                    </td>
                    <td>
                      <span className="badge badge-info">
                        {ext.section}.{ext.method}
                      </span>
                    </td>
                    <td>
                      {ext.signer ? (
                        <Link href={routes.address(ext.signer)} className="hash">
                          {shortHash(ext.signer, 8, 6)}
                        </Link>
                      ) : (
                        <span className="text-muted" title="Inherent: added to the block by the miner, not signed by any user, no fee (e.g. the block timestamp)">inherent · added by miner</span>
                      )}
                    </td>
                    <td className="num">
                      {ext.transfers.length > 0 ? (
                        formatBalance(ext.transfers.reduce((sum, t) => sum + BigInt(t.amount), 0n))
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td className="text-xs">
                      {ext.signature ? (
                        <span className={ext.signature.postQuantum ? "text-[var(--accent)]" : "text-muted"}>
                          {ext.signature.postQuantum ? "SLH-DSA" : ext.signature.scheme} · {formatNumber(ext.signature.bytes)} B
                        </span>
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </td>
                    <td>
                      <Badge ok={ext.success}>{ext.success ? "Success" : "Failed"}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title={`Events (${events.length})`} action={<span className="text-muted text-xs">all events in this block</span>}>
        {events.length === 0 ? (
          <p className="text-muted text-sm">No events</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th className="num">#</th>
                  <th>Phase</th>
                  <th>Event</th>
                  <th>Data</th>
                </tr>
              </thead>
              <tbody>
                {events.map((e) => (
                  <tr key={e.index}>
                    <td className="num">{e.index}</td>
                    <td className="text-xs">
                      {e.extrinsicIndex !== null ? (
                        <Link href={routes.extrinsic(`${block.number}-${e.extrinsicIndex}`)}>
                          extrinsic {block.number}-{e.extrinsicIndex}
                        </Link>
                      ) : (
                        <span className="badge badge-info">{e.phase}</span>
                      )}
                    </td>
                    <td>
                      {e.section}.{e.method}
                    </td>
                    <td className="hash text-xs whitespace-normal">{JSON.stringify(e.data)}</td>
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

export default function BlockPage() {
  return (
    <Suspense fallback={<Loading />}>
      <BlockPageContent />
    </Suspense>
  );
}

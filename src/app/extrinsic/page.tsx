"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { getBlock, type BlockSummary, type ExtrinsicInfo } from "@/lib/api";
import { formatBalance, formatNumber, relativeTime } from "@/lib/format";
import { indexer, IndexerError, type ExtrinsicRow } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { Badge, Card, CopyButton, ErrorState, Field, IndexerRequired, Loading, PageTitle, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";
import { RawLayout } from "@/components/RawLayout";

type Resolved =
  | { kind: "one"; block: BlockSummary; ext: ExtrinsicInfo }
  | { kind: "many"; rows: ExtrinsicRow[] }
  | { kind: "none" }
  | { kind: "needs-indexer" };

function ExtrinsicPageContent() {
  const id = useSearchParams().get("id")?.trim() ?? "";
  const { network } = useNetwork();
  const rpc = network.rpcUrl;
  const idx = network.indexerUrl;

  const { data, error, loading } = usePolling<Resolved>(
    async () => {
      let loc = /^(\d+)-(\d+)$/.exec(id);
      if (!loc) {
        if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return { kind: "none" };
        if (!idx) return { kind: "needs-indexer" };
        try {
          const { extrinsics } = await indexer.extrinsic(idx, id);
          // Substrate extrinsic hashes are not guaranteed unique; let the user pick.
          if (extrinsics.length > 1) return { kind: "many", rows: extrinsics };
          loc = ["", String(extrinsics[0].block_number), String(extrinsics[0].idx)] as unknown as RegExpExecArray;
        } catch (e) {
          if (e instanceof IndexerError && e.status === 404) return { kind: "none" };
          throw e;
        }
      }
      const res = await getBlock(rpc, loc[1]);
      const ext = res?.extrinsics[Number(loc[2])];
      return res && ext ? { kind: "one", block: res.block, ext } : { kind: "none" };
    },
    0,
    [rpc, idx, id]
  );

  if (loading) return <Loading what="Loading extrinsic" />;
  if (error) return <ErrorState title="Could not load extrinsic">{error}</ErrorState>;
  if (!data || data.kind === "none") {
    return (
      <ErrorState title="Extrinsic not found">
        No extrinsic matches <code className="break-all">{id}</code> on this network.
      </ErrorState>
    );
  }
  if (data.kind === "needs-indexer") {
    return (
      <div className="space-y-6">
        <PageTitle>Extrinsic</PageTitle>
        <IndexerRequired feature="Looking up an extrinsic by hash" />
        <p className="text-muted text-sm">
          Tip: extrinsics are always reachable from their block page as <code>/extrinsic/&lt;block&gt;-&lt;index&gt;</code>.
        </p>
      </div>
    );
  }
  if (data.kind === "many") {
    return (
      <div className="space-y-6">
        <PageTitle sub="This hash appears more than once on chain">Multiple Extrinsics</PageTitle>
        <Card>
          <ul className="space-y-2">
            {data.rows.map((r) => (
              <li key={`${r.block_number}-${r.idx}`}>
                <Link href={routes.extrinsic(`${r.block_number}-${r.idx}`)}>
                  {r.block_number}-{r.idx}
                </Link>{" "}
                <span className="text-muted">
                  {r.section}.{r.method}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    );
  }

  const { block, ext } = data;

  return (
    <div className="space-y-6">
      <PageTitle>
        Extrinsic {block.number}-{ext.index}
      </PageTitle>

      <Card>
        <dl>
          <Field label="Hash">
            <span className="hash">{ext.hash}</span>
            <CopyButton text={ext.hash} />
          </Field>
          <Field label="Block">
            <Link href={routes.block(block.number)}>#{formatNumber(block.number)}</Link>
            {block.timestamp && <span className="text-muted"> · {relativeTime(block.timestamp)}</span>}
          </Field>
          <Field label="Call">
            <span className="badge badge-info">
              {ext.section}.{ext.method}
            </span>
          </Field>
          <Field label="Result">
            <Badge ok={ext.success}>{ext.success ? "Success" : "Failed"}</Badge>
            {ext.error && <span className="text-[var(--danger)] ml-2 text-xs mono">{ext.error}</span>}
          </Field>
          <Field label="Signer">
            {ext.signer ? (
              <Link href={routes.address(ext.signer)} className="hash">
                {ext.signer}
              </Link>
            ) : (
              <span className="text-muted">Unsigned inherent — added to the block by the miner, not by any user; no signature and no fee</span>
            )}
          </Field>
          {ext.nonce !== null && <Field label="Nonce">{ext.nonce}</Field>}
          {ext.fee && <Field label="Fee">{formatBalance(ext.fee, 6)}</Field>}
          {ext.tip && ext.tip !== "0" && <Field label="Tip">{formatBalance(ext.tip, 6)}</Field>}
        </dl>
      </Card>

      {ext.transfers.length > 0 && (
        <Card title={`Transfers (${ext.transfers.length})`}>
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th>From</th>
                  <th>To</th>
                  <th className="num">Amount</th>
                </tr>
              </thead>
              <tbody>
                {ext.transfers.map((t, i) => (
                  <tr key={i}>
                    <td>
                      <Link href={routes.address(t.from)} className="hash">
                        {t.from}
                      </Link>
                    </td>
                    <td>
                      <Link href={routes.address(t.to)} className="hash">
                        {t.to}
                      </Link>
                    </td>
                    <td className="num font-semibold">{formatBalance(t.amount, 12)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {ext.signature && (
        <Card title="Signature">
          <dl>
            <Field label="Scheme">
              {ext.signature.scheme}{" "}
              {ext.signature.postQuantum ? (
                <span className="badge badge-success ml-1">post-quantum · FIPS 205</span>
              ) : (
                <span className="badge badge-fail ml-1">classical</span>
              )}
            </Field>
            <Field label="Size">{formatNumber(ext.signature.bytes)} bytes</Field>
            {ext.signature.postQuantum && (
              <Field label="Security">Hash-based (SHA-2), 128-bit post-quantum security level</Field>
            )}
            <Field label="Signature Data">
              <details>
                <summary className="cursor-pointer text-muted text-xs">Show {formatNumber(ext.signature.bytes)} bytes</summary>
                <div className="hash mt-2 max-h-48 overflow-y-auto">{ext.signature.hex}</div>
              </details>
            </Field>
          </dl>
        </Card>
      )}

      <Card title="Arguments">
        <pre className="hash whitespace-pre-wrap text-xs bg-[var(--bg-primary)] rounded-md p-3 overflow-x-auto">
          {JSON.stringify(ext.args, null, 2)}
        </pre>
      </Card>

      <Card title="Raw data">
        <RawLayout rawHex={ext.rawHex} layout={ext.layout} />
      </Card>

      <Card title={`Events (${ext.events.length})`}>
        {ext.events.length === 0 ? (
          <p className="text-muted text-sm">No events</p>
        ) : (
          <div className="overflow-x-auto -mx-2">
            <table>
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Data</th>
                </tr>
              </thead>
              <tbody>
                {ext.events.map((e, i) => (
                  <tr key={i}>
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

export default function ExtrinsicPage() {
  return (
    <Suspense fallback={<Loading />}>
      <ExtrinsicPageContent />
    </Suspense>
  );
}

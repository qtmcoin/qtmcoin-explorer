"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect } from "react";
import { getBlock, isAddress } from "@/lib/api";
import { indexer, type SearchResult } from "@/lib/indexer";
import { useNetwork } from "@/components/Providers";
import { Card, ErrorState, IndexerRequired, Loading, PageTitle, usePolling } from "@/components/ui";
import { routes } from "@/lib/routes";

const hrefFor = (r: SearchResult) =>
  r.type === "block" ? routes.block(r.id) : r.type === "extrinsic" ? routes.extrinsic(r.id) : routes.address(r.id);

function SearchResults() {
  const q = useSearchParams().get("q")?.trim() ?? "";
  const router = useRouter();
  const { network } = useNetwork();
  const idx = network.indexerUrl;

  const { data, error, loading } = usePolling<SearchResult[]>(
    async () => {
      if (!q) return [];
      if (idx) return (await indexer.search(idx, q)).results;

      // No indexer: resolve exact identifiers over RPC only.
      if (/^\d+$/.test(q)) return [{ type: "block", id: q, label: `Block #${q}` }];
      if (/^0x[0-9a-fA-F]{64}$/.test(q)) {
        const b = await getBlock(network.rpcUrl, q).catch(() => null);
        return [b ? { type: "block", id: q, label: `Block #${b.block.number}` } : { type: "extrinsic", id: q, label: `Extrinsic ${q}` }];
      }
      if (isAddress(q)) return [{ type: "account", id: q, label: `Account ${q}` }];
      return [];
    },
    0,
    [q, idx, network.rpcUrl]
  );

  // Exactly one hit: go straight there.
  useEffect(() => {
    if (data && data.length === 1) router.replace(hrefFor(data[0]));
  }, [data, router]);

  if (!q) return <ErrorState title="Enter a search term" />;
  if (loading || (data && data.length === 1)) return <Loading what={`Searching for “${q}”`} />;
  if (error) return <ErrorState title="Search failed">{error}</ErrorState>;

  return (
    <div className="space-y-6">
      <PageTitle sub={`${data?.length ?? 0} result${data?.length === 1 ? "" : "s"}`}>Search: “{q}”</PageTitle>
      {data && data.length > 0 ? (
        <Card>
          <ul className="divide-y divide-[var(--border)]">
            {data.map((r) => (
              <li key={`${r.type}:${r.id}`} className="py-2.5 flex gap-3 items-baseline">
                <span className="badge badge-info shrink-0 w-20 text-center">{r.type}</span>
                <Link href={hrefFor(r)} className="break-all">
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : (
        <div className="space-y-4">
          <Card>
            <p className="text-muted">
              Nothing matched. Try a block number, block or extrinsic hash, an account address, or a call name such as{" "}
              <code>balances.transfer</code>.
            </p>
          </Card>
          {!idx && <IndexerRequired feature="Full-text search across extrinsics" />}
        </div>
      )}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<Loading />}>
      <SearchResults />
    </Suspense>
  );
}

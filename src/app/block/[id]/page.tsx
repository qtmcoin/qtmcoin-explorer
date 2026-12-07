"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { getBlock, BlockSummary, ExtrinsicInfo } from "@/lib/api";

export default function BlockPage() {
  const params = useParams();
  const id = params.id as string;
  const [block, setBlock] = useState<BlockSummary | null>(null);
  const [extrinsics, setExtrinsics] = useState<ExtrinsicInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const result = await getBlock(id);
        if (result) {
          setBlock(result.block);
          setExtrinsics(result.extrinsics);
        } else {
          setError("Block not found");
        }
      } catch {
        setError("Failed to load block");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [id]);

  if (loading) {
    return <p className="text-[var(--text-secondary)] text-center py-12">Loading...</p>;
  }

  if (error || !block) {
    return (
      <div className="card text-center py-12">
        <p className="text-red-400">{error || "Block not found"}</p>
      </div>
    );
  }

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">
        Block #{block.number.toLocaleString()}
      </h1>

      {/* Block Details */}
      <div className="card mb-6">
        <h2 className="text-lg font-semibold mb-4">Overview</h2>
        <div className="space-y-3">
          <Row label="Block Height" value={`#${block.number.toLocaleString()}`} />
          <Row label="Timestamp" value={
            block.timestamp
              ? new Date(block.timestamp).toLocaleString()
              : "N/A"
          } />
          <Row label="Hash" value={block.hash} mono />
          <Row label="Parent Hash">
            <a href={`/block/${block.parentHash}`} className="hash">
              {block.parentHash}
            </a>
          </Row>
          <Row label="State Root" value={block.stateRoot} mono />
          <Row label="Extrinsics Root" value={block.extrinsicsRoot} mono />
          <Row label="Extrinsics" value={block.extrinsicCount.toString()} />
        </div>
      </div>

      {/* Navigation */}
      <div className="flex gap-4 mb-6">
        {block.number > 0 && (
          <a
            href={`/block/${block.number - 1}`}
            className="text-sm bg-[var(--bg-secondary)] border border-[var(--border)] px-4 py-2 rounded-md hover:border-[var(--accent)]"
          >
            ← Block #{(block.number - 1).toLocaleString()}
          </a>
        )}
        <a
          href={`/block/${block.number + 1}`}
          className="text-sm bg-[var(--bg-secondary)] border border-[var(--border)] px-4 py-2 rounded-md hover:border-[var(--accent)]"
        >
          Block #{(block.number + 1).toLocaleString()} →
        </a>
      </div>

      {/* Extrinsics */}
      <div className="card">
        <h2 className="text-lg font-semibold mb-4">
          Extrinsics ({extrinsics.length})
        </h2>
        {extrinsics.length === 0 ? (
          <p className="text-[var(--text-secondary)]">No extrinsics in this block.</p>
        ) : (
          <div className="overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th>Index</th>
                  <th>Hash</th>
                  <th>Call</th>
                  <th>Signer</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {extrinsics.map((ext) => (
                  <tr key={ext.index}>
                    <td>{block.number}-{ext.index}</td>
                    <td className="hash">
                      <a href={`/extrinsic/${ext.hash}`}>
                        {ext.hash.slice(0, 14)}...
                      </a>
                    </td>
                    <td>
                      <span className="text-[var(--accent)]">{ext.section}</span>
                      .{ext.method}
                    </td>
                    <td className="hash">
                      {ext.signer ? (
                        <a href={`/address/${ext.signer}`}>
                          {ext.signer.slice(0, 10)}...{ext.signer.slice(-6)}
                        </a>
                      ) : (
                        <span className="text-[var(--text-secondary)]">unsigned</span>
                      )}
                    </td>
                    <td>
                      <span className={ext.success ? "badge-success" : "badge-fail"}>
                        {ext.success ? "Success" : "Failed"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
  children,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start gap-1">
      <span className="text-[var(--text-secondary)] text-sm w-40 shrink-0">
        {label}
      </span>
      {children || (
        <span className={mono ? "hash" : ""}>{value}</span>
      )}
    </div>
  );
}

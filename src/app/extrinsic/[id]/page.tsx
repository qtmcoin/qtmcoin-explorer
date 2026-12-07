"use client";

import { useParams } from "next/navigation";

export default function ExtrinsicPage() {
  const params = useParams();
  const hash = params.id as string;

  return (
    <div>
      <h1 className="text-2xl font-bold mb-6">Extrinsic</h1>
      <div className="card">
        <div className="space-y-3">
          <div>
            <p className="text-[var(--text-secondary)] text-xs uppercase tracking-wider mb-1">
              Extrinsic Hash
            </p>
            <p className="hash text-base">{hash}</p>
          </div>
          <p className="text-[var(--text-secondary)] pt-4">
            Extrinsic lookup by hash requires an indexer.
            For now, find extrinsics via their block page.
          </p>
        </div>
      </div>
    </div>
  );
}

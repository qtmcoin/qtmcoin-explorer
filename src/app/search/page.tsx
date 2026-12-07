"use client";

import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, Suspense } from "react";

function SearchHandler() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const q = searchParams.get("q")?.trim() || "";

  useEffect(() => {
    if (!q) {
      router.push("/");
      return;
    }

    // Block hash (0x prefixed, 66 chars)
    if (q.startsWith("0x") && q.length === 66) {
      router.push(`/block/${q}`);
      return;
    }

    // Block number
    if (/^\d+$/.test(q)) {
      router.push(`/block/${q}`);
      return;
    }

    // Extrinsic hash
    if (q.startsWith("0x") && q.length === 66) {
      router.push(`/extrinsic/${q}`);
      return;
    }

    // Address (anything else)
    router.push(`/address/${q}`);
  }, [q, router]);

  return (
    <p className="text-[var(--text-secondary)] text-center py-12">
      Searching for &quot;{q}&quot;...
    </p>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<p className="text-[var(--text-secondary)] text-center py-12">Loading...</p>}>
      <SearchHandler />
    </Suspense>
  );
}

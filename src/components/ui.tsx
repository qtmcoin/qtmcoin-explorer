"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { shortHash } from "@/lib/format";
import { RANGES, type Range } from "@/lib/indexer";

// ----- Data hook -----

/**
 * Run `fn` on mount and every `intervalMs` (0 = once). Keeps the last good
 * data on transient errors so a polling page doesn't flash.
 */
export function usePolling<T>(fn: () => Promise<T>, intervalMs: number, deps: (string | number | null | undefined)[] = []) {
  // Results are tagged with the deps they were fetched for, so `loading` is
  // derived (no setState-in-effect) and stale data never shows for new deps.
  const key = JSON.stringify(deps);
  const [state, setState] = useState<{ key: string | null; data: T | null; error: string | null }>({
    key: null,
    data: null,
    error: null,
  });
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const d = await fnRef.current();
        if (!cancelled) setState({ key, data: d, error: null });
      } catch (e) {
        const msg = (e as Error).message || "Request failed";
        // Keep the last good data for this key on transient errors.
        if (!cancelled) setState((s) => ({ key, data: s.key === key ? s.data : null, error: msg }));
      } finally {
        if (!cancelled && intervalMs > 0) timer = setTimeout(tick, intervalMs);
      }
    };
    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [key, intervalMs]);

  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !current };
}

// ----- Layout pieces -----

export function PageTitle({ children, sub }: { children: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-xl sm:text-2xl font-bold break-all">{children}</h1>
      {sub && <p className="text-muted text-sm mt-1">{sub}</p>}
    </div>
  );
}

export function Card({
  title,
  action,
  children,
  className = "",
}: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          {title && <h2 className="text-base font-semibold">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatCard({ label, value, sub }: { label: string; value: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="card min-w-0">
      <p className="label mb-1">{label}</p>
      <p className="text-lg font-semibold truncate">{value}</p>
      {sub && <p className="text-muted text-xs mt-1 truncate">{sub}</p>}
    </div>
  );
}

/** Label/value row for detail pages. */
export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1 sm:gap-4 py-3 border-b border-[var(--border)] last:border-0">
      <dt className="label sm:pt-0.5">{label}</dt>
      <dd className="min-w-0 break-all text-sm">{children}</dd>
    </div>
  );
}

export function Loading({ what = "Loading" }: { what?: string }) {
  return <p className="text-muted text-center py-12">{what}…</p>;
}

export function ErrorState({ title = "Something went wrong", children }: { title?: string; children?: React.ReactNode }) {
  return (
    <div className="card text-center py-12">
      <p className="text-[var(--danger)] text-lg mb-2">{title}</p>
      {children && <div className="text-muted text-sm">{children}</div>}
    </div>
  );
}

export function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className={ok ? "badge badge-success" : "badge badge-fail"}>{children}</span>;
}

export function HashLink({ href, hash, full = false }: { href?: string; hash: string; full?: boolean }) {
  const text = full ? hash : shortHash(hash);
  return href ? (
    <Link href={href} className="hash" title={hash}>
      {text}
    </Link>
  ) : (
    <span className="hash" title={hash}>
      {text}
    </span>
  );
}

export function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn-ghost ml-2 align-middle"
      aria-label="Copy to clipboard"
      onClick={() => {
        navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        });
      }}
    >
      {copied ? "copied" : "copy"}
    </button>
  );
}

export function RangeTabs({ value, onChange }: { value: Range; onChange: (r: Range) => void }) {
  return (
    <div className="seg" role="tablist" aria-label="Time range">
      {RANGES.map((r) => (
        <button key={r} role="tab" aria-selected={r === value} className={r === value ? "on" : ""} onClick={() => onChange(r)}>
          {r === "all" ? "All" : r.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function Pager({
  offset,
  limit,
  total,
  onChange,
}: {
  offset: number;
  limit: number;
  total: number;
  onChange: (offset: number) => void;
}) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <div className="flex items-center justify-end gap-3 pt-4 text-sm">
      <button className="btn" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>
        ← Newer
      </button>
      <span className="text-muted">
        {page} / {pages}
      </span>
      <button className="btn" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>
        Older →
      </button>
    </div>
  );
}

/** Shown in place of a feature when the active network has no indexer configured. */
export function IndexerRequired({ feature }: { feature: string }) {
  return (
    <div className="notice">
      <strong>{feature}</strong> needs the explorer indexer, which is not configured for this network. Set{" "}
      <code>NEXT_PUBLIC_INDEXER_URL</code> (or pick a network with an indexer) to enable it.
    </div>
  );
}

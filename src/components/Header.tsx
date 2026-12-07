"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { NETWORKS, type NetworkId } from "@/lib/config";
import { useNetwork, useTheme } from "./Providers";
import { BASE_PATH } from "@/lib/routes";

const NAV = [
  { href: "/", label: "Blocks" },
  { href: "/mining", label: "Mining" },
  { href: "/miners", label: "Miners" },
];

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const term = q.trim();
    if (!term) return;
    setMenuOpen(false);
    router.push(`/search?q=${encodeURIComponent(term)}`);
  };

  const isActive = (href: string) => (href === "/" ? pathname === "/" || pathname.startsWith("/block") : pathname.startsWith(href));

  return (
    <header className="border-b border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-3">
        <Link href="/" className="flex items-center gap-2 font-bold text-[var(--text-primary)] hover:no-underline shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`${BASE_PATH}/logo.svg`} alt="" width={24} height={24} />
          <span>QTMCoin Explorer</span>
        </Link>

        <button
          className="btn-ghost ml-auto md:hidden"
          aria-expanded={menuOpen}
          aria-controls="main-nav"
          onClick={() => setMenuOpen((o) => !o)}
        >
          {menuOpen ? "Close" : "Menu"}
        </button>

        <nav
          id="main-nav"
          className={`${menuOpen ? "flex" : "hidden"} md:flex w-full md:w-auto flex-col md:flex-row gap-1 md:gap-4 text-sm`}
        >
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              onClick={() => setMenuOpen(false)}
              className={`nav-link ${isActive(n.href) ? "active" : ""}`}
            >
              {n.label}
            </Link>
          ))}
        </nav>

        <div className={`${menuOpen ? "flex" : "hidden"} md:flex w-full md:w-auto md:ml-auto flex-col md:flex-row gap-3 md:items-center`}>
          <form onSubmit={submit} className="flex gap-2 w-full md:w-auto" role="search">
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              type="search"
              aria-label="Search"
              placeholder="Block / tx hash / address / method"
              className="input w-full md:w-72"
            />
            <button type="submit" className="btn btn-primary">
              Search
            </button>
          </form>
          <div className="flex gap-2 items-center">
            <NetworkSelect />
            <ThemeButton />
          </div>
        </div>
      </div>
      <NetworkBanner />
    </header>
  );
}

function ThemeButton() {
  const { theme, toggleTheme } = useTheme();
  return (
    <button className="btn-ghost" onClick={toggleTheme} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
      {theme === "dark" ? "☀ Light" : "☾ Dark"}
    </button>
  );
}

function NetworkSelect() {
  const { network, setNetwork } = useNetwork();
  const [editing, setEditing] = useState(false);
  const [rpc, setRpc] = useState(network.id === "custom" ? network.rpcUrl : "");
  const [idx, setIdx] = useState(network.id === "custom" ? network.indexerUrl ?? "" : "");
  const [err, setErr] = useState<string | null>(null);

  const onSelect = (id: NetworkId) => {
    if (id === "custom") {
      setEditing(true);
      return;
    }
    setEditing(false);
    setNetwork(id);
  };

  const applyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^wss?:\/\/.+/.test(rpc.trim())) return setErr("RPC must start with ws:// or wss://");
    if (idx.trim() && !/^https?:\/\/.+/.test(idx.trim())) return setErr("Indexer must start with http:// or https://");
    setErr(null);
    setEditing(false);
    setNetwork("custom", { rpcUrl: rpc.trim(), indexerUrl: idx.trim() || null });
  };

  return (
    <div className="relative">
      <select
        aria-label="Network"
        className="input pr-8"
        data-network={network.id}
        value={editing ? "custom" : network.id}
        onChange={(e) => onSelect(e.target.value as NetworkId)}
      >
        {Object.values(NETWORKS).map((n) => (
          <option key={n.id} value={n.id}>
            {n.name}
          </option>
        ))}
        <option value="custom">Custom RPC…</option>
      </select>
      {editing && (
        <form onSubmit={applyCustom} className="popover flex flex-col gap-2">
          <label className="label" htmlFor="custom-rpc">
            Node RPC
          </label>
          <input id="custom-rpc" className="input" placeholder="wss://…" value={rpc} onChange={(e) => setRpc(e.target.value)} />
          <label className="label" htmlFor="custom-idx">
            Indexer API (optional)
          </label>
          <input
            id="custom-idx"
            className="input"
            placeholder="https://…"
            value={idx}
            onChange={(e) => setIdx(e.target.value)}
          />
          {err && <p className="text-[var(--danger)] text-xs">{err}</p>}
          <div className="flex gap-2 justify-end">
            <button type="button" className="btn-ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary">
              Connect
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

function NetworkBanner() {
  const { network } = useNetwork();
  if (network.id === "mainnet") return null;
  const text =
    network.id === "testnet"
      ? "Testnet — coins have no value"
      : network.id === "local"
        ? `Local development node (${network.rpcUrl})`
        : `Custom endpoint (${network.rpcUrl})`;
  return (
    <div className="net-banner" data-network={network.id}>
      {text}
    </div>
  );
}

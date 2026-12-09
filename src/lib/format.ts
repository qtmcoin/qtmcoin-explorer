import { FALLBACK_DECIMALS, FALLBACK_SYMBOL } from "./config";

let decimals = FALLBACK_DECIMALS;
let symbol = FALLBACK_SYMBOL;

/** Called once the chain's properties are known (tokenDecimals / tokenSymbol). */
export function setTokenInfo(d: number | null, s: string | null) {
  decimals = d ?? FALLBACK_DECIMALS;
  symbol = s ?? FALLBACK_SYMBOL;
}

export function tokenSymbol() {
  return symbol;
}

/** Format a raw on-chain balance (smallest unit) as a human amount. */
export function formatBalance(raw: string | bigint, maxFrac = 4, withSymbol = true): string {
  const n = typeof raw === "bigint" ? raw : BigInt(raw);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  const unit = 10n ** BigInt(decimals);
  const whole = abs / unit;
  const frac = abs % unit;
  const fracStr = frac.toString().padStart(decimals, "0").slice(0, maxFrac).replace(/0+$/, "");
  // A non-zero amount must never display as "0": show the smallest visible step instead.
  if (whole === 0n && frac > 0n && !fracStr) {
    const step = maxFrac > 0 ? `0.${"0".repeat(maxFrac - 1)}1` : "1";
    return `${neg ? ">-" : "<"}${step}${withSymbol ? ` ${symbol}` : ""}`;
  }
  const body = `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${fracStr ? "." + fracStr : ""}`;
  return withSymbol ? `${body} ${symbol}` : body;
}

/** Plain number (for chart axes) from a raw balance. Loses precision past ~15 digits, fine for charts. */
export function balanceToNumber(raw: bigint): number {
  return Number(raw) / 10 ** decimals;
}

export function shortHash(h: string, head = 10, tail = 6): string {
  if (!h || h.length <= head + tail + 3) return h;
  return `${h.slice(0, head)}…${h.slice(-tail)}`;
}

export function relativeTime(ms: number | null, now = Date.now()): string {
  if (!ms) return "—";
  const diff = Math.max(0, now - ms);
  if (diff < 60_000) return `${Math.floor(diff / 1000)}s ago`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return new Date(ms).toLocaleString();
}

export function formatDuration(secs: number): string {
  if (!isFinite(secs)) return "—";
  if (secs < 60) return `${secs.toFixed(1)}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${Math.round(secs % 60)}s`;
  if (secs < 86400) return `${Math.floor(secs / 3600)}h ${Math.round((secs % 3600) / 60)}m`;
  return `${(secs / 86400).toFixed(1)} days`;
}

const SI = ["", "K", "M", "G", "T", "P", "E"];

function siParts(v: number, digits: number): [string, string] {
  if (!isFinite(v)) return ["—", ""];
  if (v === 0) return ["0", ""];
  let i = 0;
  while (Math.abs(v) >= 1000 && i < SI.length - 1) {
    v /= 1000;
    i++;
  }
  const a = Math.abs(v);
  if (Number.isInteger(v)) return [String(v), SI[i]];
  return [v.toFixed(a < 10 ? digits : a < 100 ? 1 : 0), SI[i]];
}

/** 1234567 -> "1.23M" */
export function formatSI(v: number, digits = 2): string {
  const [num, prefix] = siParts(v, digits);
  return num + prefix;
}

export function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

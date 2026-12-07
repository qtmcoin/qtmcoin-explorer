import type { Metadata } from "next";

const short = (s: string) => (s.length > 20 ? `${s.slice(0, 10)}…${s.slice(-6)}` : s);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = decodeURIComponent((await params).id);
  const label = /^\d+$/.test(id) ? `#${Number(id).toLocaleString("en-US")}` : short(id);
  return {
    title: `Block ${label}`,
    description: `Details for QTMCoin block ${label}: hash, PoW nonce, miner, timestamp and extrinsics.`,
    openGraph: { title: `Block ${label} | QTMCoin Explorer` },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

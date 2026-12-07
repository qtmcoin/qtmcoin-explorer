import type { Metadata } from "next";

const short = (s: string) => (s.length > 20 ? `${s.slice(0, 10)}…${s.slice(-6)}` : s);

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const id = decodeURIComponent((await params).id);
  const label = short(id);
  return {
    title: `Extrinsic ${label}`,
    description: `QTMCoin extrinsic ${label}: call, signer, fee, signature scheme and events.`,
    openGraph: { title: `Extrinsic ${label} | QTMCoin Explorer` },
  };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

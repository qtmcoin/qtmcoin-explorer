import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Block",
  description: "QTMCoin block details: hash, PoW nonce, miner, timestamp and extrinsics.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

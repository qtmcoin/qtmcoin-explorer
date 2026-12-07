import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Miner",
  description: "Blocks found and reward history for a QTMCoin miner.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

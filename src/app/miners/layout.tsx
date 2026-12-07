import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Top Miners",
  description: "QTMCoin miner leaderboard ranked by blocks found.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

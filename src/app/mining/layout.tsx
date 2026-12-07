import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Mining",
  description: "QTMCoin network hashrate, difficulty, block time distribution and emission schedule.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Mining",
  description: "QTMCoin difficulty, block times, block rewards and total issuance, read from the chain.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

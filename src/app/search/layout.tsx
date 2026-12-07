import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Search",
  description: "Search QTMCoin blocks, extrinsics and accounts.",
  robots: { index: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

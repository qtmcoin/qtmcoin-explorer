import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Extrinsic",
  description: "QTMCoin extrinsic details: call, signer, fee, signature scheme and events.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

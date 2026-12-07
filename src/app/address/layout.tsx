import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Account",
  description: "QTMCoin account balance and transaction history.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}

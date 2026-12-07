import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Header } from "@/components/Header";
import { NetworkGate, Providers, THEME_INIT_SCRIPT } from "@/components/Providers";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "QTMCoin Explorer — Post-Quantum PoW Blockchain",
    template: "%s | QTMCoin Explorer",
  },
  description:
    "Explore blocks, transactions, accounts and mining statistics on QTMCoin, the post-quantum proof-of-work Layer-1 secured by hash-based SLH-DSA signatures.",
  applicationName: "QTMCoin Explorer",
  keywords: ["QTMCoin", "block explorer", "post-quantum", "SLH-DSA", "SPHINCS+", "proof of work", "blockchain"],
  openGraph: {
    type: "website",
    siteName: "QTMCoin Explorer",
    title: "QTMCoin Explorer",
    description: "Blocks, transactions, accounts and mining statistics for the QTMCoin network.",
    // Absolute URL: SITE_URL may include a sub-path (GitHub Pages), which a
    // root-relative image path would drop.
    images: [{ url: `${SITE_URL}/og.png`, width: 1200, height: 630, alt: "QTMCoin Explorer" }],
  },
  twitter: {
    card: "summary_large_image",
    images: [`${SITE_URL}/og.png`],
    site: "@QTMCoin0x",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#060b18" },
    { media: "(prefers-color-scheme: light)", color: "#f4f6fa" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-screen flex flex-col">
        <Providers>
          <Header />
          <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex-1">
            <NetworkGate>{children}</NetworkGate>
          </main>
          <footer className="border-t border-[var(--border)] px-4 sm:px-6 py-6 mt-12">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row gap-2 justify-between text-[var(--text-secondary)] text-sm">
              <span>QTMCoin Explorer — Post-Quantum Layer-1</span>
              <span className="flex gap-4">
                <a href="https://www.qtmcoin.com">Website</a>
                <a href="https://qtmcoin.github.io/docs-site/">Docs</a>
                <a href="https://github.com/qtmcoin/qtmcoin-explorer">GitHub</a>
              </span>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}

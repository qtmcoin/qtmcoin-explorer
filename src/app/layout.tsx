import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "QTMCoin Explorer",
  description: "Block explorer for the QTMCoin network",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <header className="border-b border-[var(--border)] px-6 py-4">
          <div className="max-w-7xl mx-auto flex items-center justify-between">
            <a href="/" className="text-lg font-bold text-[var(--text-primary)] no-underline hover:no-underline">
              ⛓ QTMCoin Explorer
            </a>
            <SearchBar />
          </div>
        </header>
        <main className="max-w-7xl mx-auto px-6 py-8">{children}</main>
        <footer className="border-t border-[var(--border)] px-6 py-6 mt-12">
          <div className="max-w-7xl mx-auto text-center text-[var(--text-secondary)] text-sm">
            QTMCoin Explorer — Post-Quantum Layer-1 Blockchain
          </div>
        </footer>
      </body>
    </html>
  );
}

function SearchBar() {
  return (
    <form action="/search" method="GET" className="flex gap-2">
      <input
        name="q"
        type="text"
        placeholder="Search block / tx / address..."
        className="bg-[var(--bg-secondary)] border border-[var(--border)] rounded-md px-4 py-2 text-sm text-[var(--text-primary)] w-80 focus:outline-none focus:border-[var(--accent)]"
      />
      <button
        type="submit"
        className="bg-[var(--accent-dim)] text-[var(--accent)] px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--accent)] hover:text-black transition"
      >
        Search
      </button>
    </form>
  );
}

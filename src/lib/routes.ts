// Detail pages use query params (e.g. /block?id=42) so the site can be a
// fully static export (GitHub Pages) — no server-side dynamic routes.

const q = (path: string, id: string | number) => `${path}?id=${encodeURIComponent(String(id))}`;

export const routes = {
  block: (id: string | number) => q("/block", id),
  extrinsic: (id: string) => q("/extrinsic", id),
  address: (id: string) => q("/address", id),
  miner: (id: string) => q("/miner", id),
};

/** Prefix for files in /public when the site is served under a sub-path. */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";

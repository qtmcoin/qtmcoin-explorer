import type { NextConfig } from "next";

// STATIC_EXPORT=1 builds a fully static site into ./out (GitHub Pages).
// Otherwise a standalone Node server is built (Docker / self-hosting).
const isStatic = process.env.STATIC_EXPORT === "1";
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: isStatic ? "export" : "standalone",
  basePath: basePath || undefined,
  // GitHub Pages serves directories as index.html, so emit /block/index.html etc.
  trailingSlash: isStatic,
  turbopack: {
    rules: {
      // Tailwind CSS v4 — without this loader `@import "tailwindcss"` emits no utilities.
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

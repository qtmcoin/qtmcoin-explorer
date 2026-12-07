import type { MetadataRoute } from "next";

export const dynamic = "force-static";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/mining", "/miners"].map((p) => ({
    url: `${SITE_URL}${p}`,
    changeFrequency: "always",
    priority: p === "" ? 1 : 0.8,
  }));
}

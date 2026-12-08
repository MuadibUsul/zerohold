import type { MetadataRoute } from "next";

/** The hosted checkout serves private per-customer sessions only — keep it out of every index. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}

import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date("2026-12-13");
  return [
    { url: `${SITE.url}/`, lastModified, changeFrequency: "weekly", priority: 1.0 },
    { url: `${SITE.url}/docs`, lastModified, changeFrequency: "weekly", priority: 0.9 },
    { url: `${SITE.url}/legal`, lastModified, changeFrequency: "yearly", priority: 0.4 },
    { url: `${SITE.url}/legal/terms`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE.url}/legal/privacy`, lastModified, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE.url}/legal/cookies`, lastModified, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE.url}/legal/acceptable-use`, lastModified, changeFrequency: "yearly", priority: 0.3 },
  ];
}

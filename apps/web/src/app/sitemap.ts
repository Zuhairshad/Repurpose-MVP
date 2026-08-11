import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["", "/features", "/how-it-works", "/integrations", "/pricing", "/privacy", "/terms"];
  const siteUrl = process.env.APP_URL ?? "http://localhost:3000";
  return routes.map((route) => ({ url: `${siteUrl}${route || "/"}`, lastModified: new Date("2026-08-12T00:00:00.000Z"), changeFrequency: "monthly", priority: route === "" ? 1 : 0.7 }));
}

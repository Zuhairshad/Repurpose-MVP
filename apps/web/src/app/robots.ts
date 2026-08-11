import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = process.env.APP_URL ?? "http://localhost:3000";
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/auth/", "/overview", "/connections", "/workflows", "/content", "/settings", "/admin"] }], sitemap: `${siteUrl}/sitemap.xml` };
}

import type { MetadataRoute } from "next";

// read per request: the address comes from the host's settings, and a build has no database
export const dynamic = "force-dynamic";

// private pages and one-time links; they are noindex too, for crawlers that get there anyway
const PRIVATE = ["/admin", "/account", "/checkout", "/pay/", "/invite/", "/preferences/", "/waitlist/confirm/", "/verify", "/reset"];

export default function robots(): MetadataRoute.Robots {
  const site = process.env.APP_URL;
  return { rules: { userAgent: "*", allow: "/", disallow: PRIVATE }, sitemap: site ? new URL("/sitemap.xml", site).href : undefined };
}

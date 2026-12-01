import type { MetadataRoute } from "next";
import { getDrop } from "@/lib/catalogue";
import { dropPath } from "@/lib/format";

export const dynamic = "force-dynamic"; // which drop is current is live

/** The landing, the current drop and its products. A sitemap needs full addresses, so it is empty without APP_URL. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = process.env.APP_URL;
  if (!site) return [];
  const drop = await getDrop();
  const products = new Set(drop?.editions.map((edition) => `/p/${edition.slug}`));
  return ["/", ...(drop ? [dropPath(drop.number)] : []), ...products].map((path) => ({ url: new URL(path, site).href }));
}

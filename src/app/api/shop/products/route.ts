import { polledCatalog, polledDrop } from "@/lib/catalogue";
import { searchProducts, shopProducts } from "@/lib/shop-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  const items = searchProducts(shopProducts(await polledDrop(), await polledCatalog()), q.slice(0, 200));
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}

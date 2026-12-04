import { polledCatalog, polledDrop } from "@/lib/catalogue";
import { shopProducts } from "@/lib/shop-api";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: RouteContext<"/api/shop/products/[id]">) {
  const { id } = await params;
  const found = shopProducts(await polledDrop(), await polledCatalog()).find((p) => p.id === id);
  return Response.json(found ?? { error: { code: "NOT_FOUND", message: "product not found" } }, {
    status: found ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}

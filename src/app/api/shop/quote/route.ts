import { polledCatalog, polledDrop } from "@/lib/catalogue";
import { quote, shopProducts } from "@/lib/shop-api";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const result = body && typeof body === "object" ? quote(shopProducts(await polledDrop(), await polledCatalog()), body) : { error: { code: "INVALID_REQUEST", message: "body must be JSON" } };
  const status = !("error" in result) ? 200 : result.error.code === "NOT_FOUND" ? 404 : 422;
  return Response.json(result, { status, headers: { "Cache-Control": "no-store" } });
}

import { polledCatalog } from "@/lib/catalogue";

export const dynamic = "force-dynamic";

// 404 unless CATALOG=1 (getCatalog), so the catalog stays invisible where it is off
export async function GET() {
  const catalog = await polledCatalog();
  return Response.json(catalog ?? { error: "not_found" }, {
    status: catalog ? 200 : 404,
    headers: { "Cache-Control": "no-store" },
  });
}

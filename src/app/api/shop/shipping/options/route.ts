import { shippingOptions } from "@/lib/shop-api";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const region = new URL(request.url).searchParams.get("region") ?? "HCM";
  return Response.json({ items: shippingOptions(region.slice(0, 120)) }, { headers: { "Cache-Control": "no-store" } });
}

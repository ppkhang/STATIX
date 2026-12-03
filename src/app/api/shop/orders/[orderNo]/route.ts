import { appUrl } from "@/lib/senders";
import { buyer, shopError, shopJson } from "@/lib/shop-auth";
import { orderByNo } from "@/lib/shop-orders";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: RouteContext<"/api/shop/orders/[orderNo]">) {
  const who = await buyer(request);
  if (!who.account) return who.response;
  const done = await orderByNo(who.account.id, (await params).orderNo, appUrl());
  return done.ok ? shopJson(done.view) : shopError(done.error.code, done.error.status, done.error.message);
}

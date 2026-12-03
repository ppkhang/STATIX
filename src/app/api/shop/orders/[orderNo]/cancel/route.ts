import { after } from "next/server";
import { appUrl } from "@/lib/senders";
import { buyer, shopError, shopJson } from "@/lib/shop-auth";
import { cancelByNo } from "@/lib/shop-orders";
import { sendUcpEvent } from "@/lib/ucp-events";

export const dynamic = "force-dynamic";

/** `only_if_unpaid`: UCP did not ask the user, so a paid order is refused (ORDER_PAID) instead of being cancelled. */
export async function POST(request: Request, { params }: RouteContext<"/api/shop/orders/[orderNo]/cancel">) {
  const who = await buyer(request, false, { name: "cancel", max: 30, seconds: 3600 });
  if (!who.account) return who.response;
  const unpaidOnly = new URL(request.url).searchParams.get("only_if_unpaid") === "true";
  const orderNo = (await params).orderNo;
  const done = await cancelByNo(who.account.id, orderNo, request.headers.get("idempotency-key"), unpaidOnly, appUrl());
  if (!done.ok) return shopError(done.error.code, done.error.status, done.error.message);
  after(() => sendUcpEvent(orderNo.slice(0, 40), "order.cancelled"));
  return shopJson(done.body);
}

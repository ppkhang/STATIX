import { appUrl } from "@/lib/senders";
import { buyer, shopError, shopJson } from "@/lib/shop-auth";
import { orderByKey, placeOrder } from "@/lib/shop-orders";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const who = await buyer(request, false, { name: "order", max: 30, seconds: 3600 });
  if (!who.account) return who.response;
  const body = await request.json().catch(() => null);
  const done = await placeOrder(who.account.id, body?.checkout_id, request.headers.get("idempotency-key"), appUrl());
  return done.ok ? Response.json(done.view, { status: 201, headers: { "Cache-Control": "no-store" } }) : shopError(done.error.code, done.error.status, done.error.message);
}

/** Look an order up by the key it was placed with, after a timeout. */
export async function GET(request: Request) {
  const who = await buyer(request);
  if (!who.account) return who.response;
  const done = await orderByKey(who.account.id, new URL(request.url).searchParams.get("idempotency_key") ?? "", appUrl());
  return done.ok ? shopJson(done.view) : shopError(done.error.code, done.error.status, done.error.message);
}

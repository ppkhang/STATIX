// Signed notices to UCP when an order that came through UCP changes. Sent once, after the change is saved: a lost one is
// caught by UCP's own polling within about 30 s (plan D3). Relative imports, so the signature can be tested outside Next.
import { createHmac, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { customerOrder } from "../db/schema";
import { ucpOrderStatus } from "./shop-api";

/** `sha256=` + HMAC of `timestamp.body`, over the exact bytes sent. UCP checks it the same way. */
export const signEvent = (secret: string, timestamp: string, body: string) =>
  "sha256=" + createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");

export type UcpEvent = "order.paid" | "order.payment_failed" | "order.cancelled" | "order.status_changed";

export function eventBody(type: UcpEvent, orderNo: string, status: string, extra: Record<string, unknown> = {}, now = new Date()) {
  const data = { order_id: orderNo, status: ucpOrderStatus(status), ...extra };
  return JSON.stringify({ id: `evt_${randomUUID().replaceAll("-", "").slice(0, 16)}`, type, created_at: now.toISOString(), data });
}

/** Tells UCP about an order, if it came through UCP and a webhook is set up. Never throws: the change is already saved. */
export async function sendUcpEvent(orderNo: string, type: UcpEvent, extra: Record<string, unknown> = {}, env: Record<string, string | undefined> = process.env) {
  const url = env.UCP_WEBHOOK_URL, secret = env.UCP_WEBHOOK_SECRET;
  if (!url || !secret) return;
  try {
    const [order] = await db.select({ status: customerOrder.status, checkoutId: customerOrder.checkoutId }).from(customerOrder).where(eq(customerOrder.orderNo, orderNo));
    if (!order?.checkoutId) return; // a website order: UCP knows nothing of it
    const body = eventBody(type, orderNo, order.status, extra);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const response = await fetch(url, {
      method: "POST", body, signal: AbortSignal.timeout(3000),
      headers: {
        "content-type": "application/json", "x-statix-event-id": JSON.parse(body).id,
        "x-statix-timestamp": timestamp, "x-statix-signature": signEvent(secret, timestamp, body),
      },
    });
    if (!response.ok) console.warn(`UCP webhook ${type} for ${orderNo}: answered ${response.status}`);
  } catch (error) {
    console.warn(`UCP webhook ${type} for ${orderNo} failed: ${(error as Error).message}`);
  }
}

// UCP orders (slice C): turn a checkout's holds into an unpaid order, and read it back. Scoped to the account, and
// only to orders that came through UCP (those with a checkout_id): a website order is invisible here.
// Relative imports, so scripts can run this outside Next.
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { customerOrder, hold, payment, refund, shopCheckout, editionUnit, orderLine } from "../db/schema";
import { extendHold } from "./holds";
import { findOrder } from "./orders";
import { cancelForUcp, expireStaleOrders, startPayment } from "./payments";
import { mockPaymentsOn } from "./payment-rules";
import { ucpOrderStatus, ucpPaymentStatus, type ShopError } from "./shop-api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[\x21-\x7e]{1,200}$/; // visible characters only
export type OrderView = NonNullable<Awaited<ReturnType<typeof viewOf>>>;
type Done = { ok: true; view: OrderView } | { ok: false; error: ShopError };
const fail = (code: string, status: number, message: string): Done => ({ ok: false, error: { code, status, message } });

const START_ERRORS: Record<string, ShopError> = {
  noHold: { code: "CHECKOUT_EXPIRED", status: 409, message: "the hold on these units has ended" },
  noAddress: { code: "NOT_ELIGIBLE", status: 403, message: "add a default shipping address on the STATIX website first" },
  twoDrops: { code: "INVALID_REQUEST", status: 422, message: "units from two drops, or from the catalog and a drop, cannot be bought together" },
  closed: { code: "NOT_OPEN", status: 409, message: "the drop is closed" },
  badKey: { code: "IDEMPOTENCY_CONFLICT", status: 422, message: "this key belongs to another order" },
};

/** The order as the mock shop shows it: `id` is the order number, so both apps show the same one (plan D6). */
async function viewOf(accountId: string, orderNo: string, appUrl: string) {
  const order = await findOrder(accountId, orderNo);
  if (!order || !order.checkoutId) return null;
  const [attempt] = await db.select({ status: payment.status, txn: payment.providerTxnId, key: payment.idempotencyKey })
    .from(payment).where(eq(payment.orderId, order.id)).orderBy(desc(payment.createdAt)).limit(1);
  const pending = order.status === "pending";
  // the payment window is how long the units stay held: when they lapse, the order is cancelled
  const [window] = pending ? await db.select({ at: sql<Date | null>`min(${hold.expiresAt})` }).from(orderLine)
    .innerJoin(editionUnit, eq(orderLine.editionUnitId, editionUnit.id)).innerJoin(hold, eq(editionUnit.holdId, hold.id))
    .where(and(eq(orderLine.orderId, order.id), eq(hold.status, "active"))) : [];
  const [back] = await db.select({ id: refund.id }).from(refund).innerJoin(payment, eq(refund.paymentId, payment.id)).where(eq(payment.orderId, order.id)).limit(1);
  return {
    id: order.orderNo, status: ucpOrderStatus(order.status), payment_status: ucpPaymentStatus(attempt?.status),
    lines: order.lines.map((l) => ({ variant_id: null, name: `${l.name} (${l.colour})`, unit_price: l.priceVnd, quantity: 1, amount: l.priceVnd, unit_number: l.number })),
    subtotal: order.subtotalVnd, shipping_fee: order.shippingVnd, discount: 0, total: order.totalVnd,
    idempotency_key: attempt?.key ?? null, refund_ref: back?.id ?? null, region: (order.shipTo as { province?: string }).province ?? null,
    shipping_method_id: "standard", created_at: order.createdAt.toISOString(),
    payment_deadline: window?.at ? new Date(window.at).toISOString() : null,
    payment_url: pending && attempt?.txn ? `${appUrl}/pay/mock/${attempt.txn}` : null,
    order_url: `${appUrl}/account/orders/${order.orderNo}`,
  };
}

const read = async (accountId: string, orderNo: string, appUrl: string): Promise<Done> => {
  const view = await viewOf(accountId, orderNo, appUrl);
  return view ? { ok: true, view } : fail("NOT_FOUND", 404, "order not found");
};

/** Place the order for a checkout. The same key for the same checkout gives back the same order. */
export async function placeOrder(accountId: string, checkoutId: unknown, key: string | null, appUrl: string): Promise<Done> {
  if (!mockPaymentsOn()) return fail("INVALID_REQUEST", 422, "online payment is not set up on this shop yet");
  if (!key || !KEY.test(key)) return fail("INVALID_REQUEST", 400, "Idempotency-Key header is required");
  if (typeof checkoutId !== "string" || !UUID.test(checkoutId)) return fail("NOT_FOUND", 404, "checkout not found");
  const [co] = await db.select().from(shopCheckout).where(and(eq(shopCheckout.id, checkoutId), eq(shopCheckout.accountId, accountId)));
  if (!co) return fail("NOT_FOUND", 404, "checkout not found");

  const [seen] = await db.select({ no: customerOrder.orderNo, checkoutId: customerOrder.checkoutId, owner: customerOrder.accountId }).from(payment)
    .innerJoin(customerOrder, eq(payment.orderId, customerOrder.id)).where(eq(payment.idempotencyKey, key));
  if (seen) {
    if (seen.owner !== accountId || seen.checkoutId !== co.id) return fail("IDEMPOTENCY_CONFLICT", 422, "key already used for another checkout");
    return read(accountId, seen.no, appUrl);
  }
  await expireStaleOrders(accountId);
  if (co.status !== "open") return fail("CHECKOUT_EXPIRED", 409, `checkout is ${co.status}`);

  // the mock provider stands in for VNPay here; real providers come with the real payment connection
  const started = await startPayment(accountId, "vnpay", key, co.id);
  if (!started.ok) {
    const e = START_ERRORS[started.error] ?? START_ERRORS.noHold;
    return fail(e.code, e.status, e.message);
  }
  const [order] = await db.select({ no: customerOrder.orderNo }).from(payment)
    .innerJoin(customerOrder, eq(payment.orderId, customerOrder.id)).where(eq(payment.providerTxnId, started.txn));
  // the hold's one extension becomes the payment window (plan D2); if it was used up by a renewal, the rest of the hold is the window
  const held = await db.select({ id: hold.id }).from(hold).where(and(eq(hold.checkoutId, co.id), eq(hold.status, "active")));
  for (const { id } of held) await extendHold(accountId, id);
  await db.update(shopCheckout).set({ status: "converted" }).where(eq(shopCheckout.id, co.id));
  return read(accountId, order.no, appUrl);
}

/** Orders are read after the unpaid ones that ran out have been cancelled, or UCP would never see them expire. */
export async function orderByNo(accountId: string, orderNo: string, appUrl: string): Promise<Done> {
  await expireStaleOrders(accountId);
  return read(accountId, orderNo.slice(0, 40), appUrl);
}

export async function orderByKey(accountId: string, key: string, appUrl: string): Promise<Done> {
  await expireStaleOrders(accountId);
  if (!KEY.test(key)) return fail("NOT_FOUND", 404, "no order for this key");
  const [row] = await db.select({ no: customerOrder.orderNo }).from(payment).innerJoin(customerOrder, eq(payment.orderId, customerOrder.id))
    .where(and(eq(payment.idempotencyKey, key), eq(customerOrder.accountId, accountId)));
  return row ? read(accountId, row.no, appUrl) : fail("NOT_FOUND", 404, "no order for this key");
}

/** UCP cancels an order. The answer has the mock shop's shape: the order, and the refund reference if money is due back. */
export async function cancelByNo(accountId: string, orderNo: string, key: string | null, onlyIfUnpaid: boolean, appUrl: string):
  Promise<{ ok: true; body: { order: OrderView; refund_ref: string | null } } | { ok: false; error: ShopError }> {
  if (!key || !KEY.test(key)) return { ok: false, error: { code: "INVALID_REQUEST", status: 400, message: "Idempotency-Key header is required" } };
  await expireStaleOrders(accountId);
  const done = await cancelForUcp(accountId, orderNo.slice(0, 40), key, onlyIfUnpaid);
  if (!done.ok) {
    const errors: Record<string, ShopError> = {
      gone: { code: "NOT_FOUND", status: 404, message: "order not found" },
      paid: { code: "ORDER_PAID", status: 409, message: "the order is paid or being paid, the user has to agree" },
      cannot: { code: "CANNOT_CANCEL", status: 409, message: "this order can no longer be cancelled" },
      keyUsed: { code: "IDEMPOTENCY_CONFLICT", status: 422, message: "key already used for another order" },
    };
    return { ok: false, error: errors[done.error] };
  }
  const view = await viewOf(accountId, done.orderNo, appUrl);
  return { ok: true, body: { order: view!, refund_ref: view!.refund_ref } };
}

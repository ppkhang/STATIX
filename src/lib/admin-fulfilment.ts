// A8, moving a paid order to the buyer (FR-061, FR-062, FR-070, PRC-04). Carriers aren't connected: staff type the
// tracking code. As in admin-drops.ts, the role check and the audit row live with the change.
// Relative imports, so scripts/check-payments.ts can run this outside Next.
import { and, eq, isNull } from "drizzle-orm";
import { db } from "../db";
import { account, customerOrder, orderLine, physicalUnit, shipment } from "../db/schema";
import { CARRIERS, toCode, type OrderStatus } from "./order-rules";
import { audit, can, type Staff } from "./staff";

export type FulfilProblem = "denied" | "gone" | "wrongStatus" | "badSerial" | "serialUsed" | "badQc" | "notChecked" | "badCarrier" | "badTracking";
export type FulfilResult = { ok: true } | { ok: false; error: FulfilProblem };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const no = (error: FulfilProblem) => ({ ok: false as const, error });

/**
 * Runs one step with the order row locked and its status read under that lock. cancelOrder() locks the same row,
 * so a buyer cancelling while staff ship ends as one or the other. A step never waits for another order's lock.
 */
async function step(actor: Staff, orderNo: string, from: OrderStatus[], work: (tx: Tx, orderId: string, status: OrderStatus) => Promise<FulfilResult>): Promise<FulfilResult> {
  if (!can(actor.role, "orders")) return no("denied");
  return db.transaction(async (tx) => {
    const [order] = await tx.select({ id: customerOrder.id, status: customerOrder.status }).from(customerOrder)
      .where(eq(customerOrder.orderNo, orderNo)).for("update");
    if (!order) return no("gone");
    if (!from.includes(order.status)) return no("wrongStatus");
    return work(tx, order.id, order.status);
  });
}

async function move(tx: Tx, actor: Staff, orderId: string, from: OrderStatus, to: OrderStatus, extra: Record<string, string> = {}): Promise<FulfilResult> {
  await tx.update(customerOrder).set({ status: to }).where(eq(customerOrder.id, orderId));
  await audit({ adminId: actor.id, entity: "order", entityId: orderId, action: to, oldValue: { status: from }, newValue: { status: to, ...extra } }, tx);
  return { ok: true };
}

export const startPacking = (actor: Staff, orderNo: string) =>
  step(actor, orderNo, ["paid", "confirmed"], (tx, id, status) => move(tx, actor, id, status, "packing"));

/** The device picked for one numbered unit, and whether it passed. Saving again replaces it (a swap after a fail). */
export async function recordUnit(actor: Staff, orderNo: string, lineId: string, serial: string, qc: string): Promise<FulfilResult> {
  const serialNo = toCode(serial);
  if (!serialNo) return no("badSerial");
  if (qc !== "pass" && qc !== "fail") return no("badQc");
  try {
    return await step(actor, orderNo, ["packing"], async (tx, orderId) => {
      const [line] = await tx.select({ unitId: orderLine.editionUnitId }).from(orderLine)
        .where(and(eq(orderLine.id, lineId), eq(orderLine.orderId, orderId), isNull(orderLine.releasedAt)));
      if (!line) return no("gone");
      const [before] = await tx.select({ serialNo: physicalUnit.serialNo, qcResult: physicalUnit.qcResult }).from(physicalUnit)
        .where(eq(physicalUnit.editionUnitId, line.unitId));
      await tx.insert(physicalUnit).values({ editionUnitId: line.unitId, serialNo, qcResult: qc })
        .onConflictDoUpdate({ target: physicalUnit.editionUnitId, set: { serialNo, qcResult: qc } });
      await audit({ adminId: actor.id, entity: "order", entityId: orderId, action: "unit_checked", oldValue: before, newValue: { lineId, serialNo, qcResult: qc } }, tx);
      return { ok: true };
    });
  } catch (error) {
    // the serial is already on another unit
    if ((error as { cause?: { code?: string } }).cause?.code === "23505") return no("serialUsed");
    throw error;
  }
}

/** Only once every unit on the order has a serial that passed (FR-070). */
export async function shipOrder(actor: Staff, orderNo: string, carrier: string, tracking: string): Promise<FulfilResult> {
  if (!(CARRIERS as readonly string[]).includes(carrier)) return no("badCarrier");
  const trackingCode = toCode(tracking);
  if (!trackingCode) return no("badTracking");
  return step(actor, orderNo, ["packing"], async (tx, orderId) => {
    const units = await tx.select({ qc: physicalUnit.qcResult }).from(orderLine)
      .leftJoin(physicalUnit, eq(physicalUnit.editionUnitId, orderLine.editionUnitId))
      .where(and(eq(orderLine.orderId, orderId), isNull(orderLine.releasedAt)));
    if (!units.length || units.some((unit) => unit.qc !== "pass")) return no("notChecked");
    await tx.insert(shipment).values({ orderId, carrier, trackingCode, status: "shipped" });
    return move(tx, actor, orderId, "packing", "shipped", { carrier, trackingCode });
  });
}

export const markDelivered = (actor: Staff, orderNo: string) =>
  step(actor, orderNo, ["shipped"], async (tx, orderId) => {
    await tx.update(shipment).set({ status: "delivered" }).where(eq(shipment.orderId, orderId));
    return move(tx, actor, orderId, "shipped", "delivered");
  });

/** Who to tell that an order has shipped, and how it travels. Read after shipOrder() said ok. */
export async function shippingNotice(orderNo: string) {
  const [row] = await db.select({ to: account.email, carrier: shipment.carrier, tracking: shipment.trackingCode }).from(customerOrder)
    .innerJoin(account, eq(customerOrder.accountId, account.id))
    .innerJoin(shipment, eq(shipment.orderId, customerOrder.id))
    .where(eq(customerOrder.orderNo, orderNo));
  return row ?? null;
}

// Recording a refund that someone has sent by hand. Nothing here moves money. The role check and the audit row live
// with the change. Relative imports, so scripts/check-payments.ts can run this outside Next.
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { account, customerOrder, payment, refund } from "../db/schema";
import { toCode } from "./order-rules";
import { audit, can, type Staff } from "./staff";

export type RefundProblem = "denied" | "gone" | "badReference" | "alreadySent";

/** Waiting to sent, once, with the bank's or provider's reference. */
export async function markRefundSent(actor: Staff, orderNo: string, refundId: string, reference: string): Promise<{ ok: true } | { ok: false; error: RefundProblem }> {
  const no = (error: RefundProblem) => ({ ok: false as const, error });
  if (!can(actor.role, "refunds")) return no("denied");
  const typed = toCode(reference);
  if (!typed) return no("badReference");
  return db.transaction(async (tx) => {
    // locked, so two people marking it at once can't both record a reference
    const [row] = await tx.select({ id: refund.id, status: refund.status, amountVnd: refund.amountVnd }).from(refund)
      .innerJoin(payment, eq(refund.paymentId, payment.id)).innerJoin(customerOrder, eq(payment.orderId, customerOrder.id))
      .where(and(eq(refund.id, refundId), eq(customerOrder.orderNo, orderNo))).for("update", { of: refund });
    if (!row) return no("gone");
    if (row.status !== "pending") return no("alreadySent");
    await tx.update(refund).set({ status: "sent", reference: typed }).where(eq(refund.id, row.id));
    await audit({
      adminId: actor.id, entity: "refund", entityId: row.id, action: "sent",
      oldValue: { status: "pending" }, newValue: { status: "sent", reference: typed, amountVnd: row.amountVnd, orderNo },
    }, tx);
    return { ok: true as const };
  });
}

/** Who to tell that a refund was sent. Null until it is, and for a deleted account, which has no address left. */
export async function refundNotice(refundId: string) {
  const [row] = await db.select({ to: account.email, amountVnd: refund.amountVnd, reference: refund.reference }).from(refund)
    .innerJoin(payment, eq(refund.paymentId, payment.id)).innerJoin(customerOrder, eq(payment.orderId, customerOrder.id))
    .innerJoin(account, eq(customerOrder.accountId, account.id))
    .where(and(eq(refund.id, refundId), eq(refund.status, "sent")));
  return row && !row.to.endsWith("@deleted.invalid") ? row : null;
}

"use server";

// Thin on purpose: who is asking, and what they typed. admin-drops.ts checks the role, the rules and writes the log.
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { after } from "next/server";
import { sendUcpEvent } from "./ucp-events";
import { addEdition, closeDrop, createDrop, scheduleDrop, updateDrop, updateEdition, type DropProblem, type Result } from "./admin-drops";
import { markDelivered, recordUnit, shippingNotice, shipOrder, startPacking, type FulfilProblem, type FulfilResult } from "./admin-fulfilment";
import { claimInvites, sendInvites, type ReleaseProblem } from "./invite-release";
import { appUrl, canEmail, sendEmail } from "./senders";
import { markRefundSent, refundNotice, type RefundProblem } from "./admin-refunds";
import { fromVietnamInput } from "./drop-admin-rules";
import { formatVnd } from "./format";
import { requireStaff } from "./staff-session";

export type AdminState = { error?: DropProblem | FulfilProblem | ReleaseProblem | RefundProblem; values?: Record<string, string> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function read(form: FormData) {
  const text = (name: string) => String(form.get(name) ?? "").trim();
  // digits only: Number() alone would take "1e3" and " "
  const whole = (name: string) => (/^\d{1,10}$/.test(text(name)) ? Number(text(name)) : Number.NaN);
  return {
    text, whole,
    drop: () => ({ name: text("name"), earlyAccessAt: fromVietnamInput(text("earlyAccessAt")), publicAt: fromVietnamInput(text("publicAt")), closeAt: fromVietnamInput(text("closeAt")) }),
    terms: () => ({ size: whole("size"), priceVnd: whole("priceVnd"), perPersonCap: whole("perPersonCap") }),
    values: () => Object.fromEntries([...form.entries()].filter(([name]) => !name.startsWith("$")).map(([name, value]) => [name, String(value)])),
  };
}

const done = (result: Result, input: ReturnType<typeof read>, to: string): AdminState => {
  if (!result.ok) return { error: result.error, values: input.values() };
  redirect(to);
};

const dropPage = (number: number, did: "created" | "saved" | "scheduled" | "closed" | "added") => `/admin/drops/${number}?done=${did}`;

export async function createDropAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  return done(await createDrop(me, number, input.drop()), input, dropPage(number, "created"));
}

export async function updateDropAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  return done(await updateDrop(me, number || 0, input.drop()), input, dropPage(number, "saved"));
}

export async function scheduleDropAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  return done(await scheduleDrop(me, number || 0), input, dropPage(number, "scheduled"));
}

export async function closeDropAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  return done(await closeDrop(me, number || 0), input, dropPage(number, "closed"));
}

export async function addEditionAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  const variantId = input.text("variant");
  if (!UUID.test(variantId)) return { error: "gone", values: input.values() };
  return done(await addEdition(me, number || 0, variantId, input.terms()), input, dropPage(number, "added"));
}

export async function updateEditionAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const editionId = input.text("edition");
  if (!UUID.test(editionId)) return { error: "gone", values: input.values() };
  return done(await updateEdition(me, editionId, input.terms()), input, dropPage(input.whole("number"), "saved"));
}

const orderDone = (result: FulfilResult, input: ReturnType<typeof read>, did: "packing" | "checked" | "shipped" | "delivered"): AdminState => {
  if (!result.ok) return { error: result.error, values: input.values() };
  // UCP follows packing, shipping and delivery; sendUcpEvent skips website orders
  if (did !== "checked") after(() => sendUcpEvent(input.text("order"), "order.status_changed"));
  redirect(`/admin/orders/${encodeURIComponent(input.text("order"))}?done=${did}`);
};

export async function startPackingAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("orders");
  const input = read(form);
  return orderDone(await startPacking(me, input.text("order")), input, "packing");
}

export async function recordUnitAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("orders");
  const input = read(form);
  const lineId = input.text("line");
  if (!UUID.test(lineId)) return { error: "gone", values: input.values() };
  return orderDone(await recordUnit(me, input.text("order"), lineId, input.text("serial"), input.text("qc")), input, "checked");
}

export async function shipOrderAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("orders");
  const input = read(form);
  const orderNo = input.text("order");
  const result = await shipOrder(me, orderNo, input.text("carrier"), input.text("tracking"));
  // only the call that shipped it gets "ok", so this goes once
  if (result.ok && canEmail()) await tellShipped(orderNo);
  return orderDone(result, input, "shipped");
}

/** The shipping email (FR-065), sent after the response. A failure leaves the order shipped. */
async function tellShipped(orderNo: string) {
  const t = await getTranslations("mail");
  const carriers = await getTranslations("admin.carrier");
  after(async () => {
    const notice = await shippingNotice(orderNo);
    if (!notice) return;
    const url = `${appUrl()}/account/orders/${orderNo}`;
    await sendEmail(notice.to, t("orderShipped.subject", { number: orderNo }),
      t("orderShipped.body", { number: orderNo, carrier: carriers(notice.carrier as "ghn"), tracking: notice.tracking ?? "", url }));
  });
}

export async function markDeliveredAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("orders");
  const input = read(form);
  return orderDone(await markDelivered(me, input.text("order")), input, "delivered");
}

export async function releaseInvitesAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("drops");
  const input = read(form);
  const number = input.whole("number");
  const claim = await claimInvites(me, number || 0, input.whole("limit"));
  if (!claim.ok) return { error: claim.error, values: input.values() };
  // sent after the response: a few hundred emails are too slow to wait for
  after(() => sendInvites(claim));
  redirect(`/admin/drops/${number}?done=released`);
}

export async function markRefundSentAction(_state: AdminState, form: FormData): Promise<AdminState> {
  const me = await requireStaff("refunds");
  const input = read(form);
  const refundId = input.text("refund");
  if (!UUID.test(refundId)) return { error: "gone", values: input.values() };
  const result = await markRefundSent(me, input.text("order"), refundId, input.text("reference"));
  if (!result.ok) return { error: result.error, values: input.values() };
  // only the call that recorded it gets "ok", so this goes once
  if (canEmail()) await tellRefunded(input.text("order"), refundId);
  redirect(`/admin/orders/${encodeURIComponent(input.text("order"))}?done=refunded`);
}

/** The refund email (FR-098), sent after the response. A failure leaves the refund recorded. */
async function tellRefunded(orderNo: string, refundId: string) {
  const t = await getTranslations("mail");
  after(async () => {
    const notice = await refundNotice(refundId);
    if (!notice) return;
    await sendEmail(notice.to, t("refundSent.subject", { number: orderNo }), t("refundSent.body", {
      number: orderNo, amount: formatVnd(notice.amountVnd), reference: notice.reference ?? "", url: `${appUrl()}/account/orders/${orderNo}`,
    }));
  });
}

// A10, read only (FR-092): finding one customer and what has happened to them. Nobody is listed without a search:
// this isn't for browsing people. The role check is here, with the data.
// Relative imports, so scripts/check-payments.ts can run this outside Next.
import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../db";
import { account, customerOrder, dropRun, edition, editionUnit, hold, product, tier, variant, waitlistEntry } from "../db/schema";
import { toE164VN } from "./auth-rules";
import { listOrders } from "./orders";
import { can, type Staff } from "./staff";

export const MIN_SEARCH = 3;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** By part of an email, a whole phone number or a whole order number. shortcut: the first 25 that match. */
export async function searchCustomers(actor: Staff, q: string) {
  if (!can(actor.role, "customers")) return null;
  const text = q.trim();
  if (text.length < MIN_SEARCH) return [];
  const phone = toE164VN(text);
  return db.select({ id: account.id, email: account.email, phone: account.phone, tier: tier.code }).from(account)
    .innerJoin(tier, eq(account.tierId, tier.id))
    .where(or(
      // position(), so that % and _ in the box are just characters
      sql`position(lower(${text}) in lower(${account.email})) > 0`,
      phone ? eq(account.phone, phone) : undefined,
      sql`exists (select 1 from ${customerOrder} o where o.account_id = ${account.id} and o.order_no = upper(${text}))`,
    ))
    .orderBy(asc(account.email)).limit(25);
}

export async function customerProfile(actor: Staff, id: string) {
  if (!can(actor.role, "customers") || !UUID.test(id)) return null;
  const [who] = await db.select({
    id: account.id, email: account.email, emailVerified: account.emailVerified, phone: account.phone,
    phoneVerified: account.phoneVerified, tier: tier.code, createdAt: account.createdAt,
  }).from(account).innerJoin(tier, eq(account.tierId, tier.id)).where(eq(account.id, id));
  if (!who) return null;
  // what the customer sees in their own list: payments started and left aren't orders
  const orders = await listOrders(id);
  const holds = await db.select({
    id: hold.id, status: hold.status, createdAt: hold.createdAt, expiresAt: hold.expiresAt,
    lapsed: sql<boolean>`${hold.status} = 'active' and ${hold.expiresAt} <= now()`,
    name: product.name, colour: variant.colour, drop: dropRun.name, number: editionUnit.number,
  }).from(hold)
    .innerJoin(edition, eq(hold.editionId, edition.id)).innerJoin(dropRun, eq(edition.dropId, dropRun.id))
    .innerJoin(variant, eq(edition.variantId, variant.id)).innerJoin(product, eq(variant.productId, product.id))
    // the number only while the hold still has its unit
    .leftJoin(editionUnit, eq(editionUnit.holdId, hold.id))
    .where(eq(hold.accountId, id)).orderBy(desc(hold.createdAt)).limit(20);
  // consent as it stands for this address. Only for a proven one: an unproven account's address may be someone else's
  const consent = who.emailVerified ? await db.select({
    id: waitlistEntry.id, drop: dropRun.name, status: waitlistEntry.status, marketing: waitlistEntry.marketingConsent,
    consentAt: waitlistEntry.consentAt, confirmedAt: waitlistEntry.confirmedAt,
  }).from(waitlistEntry).innerJoin(dropRun, eq(waitlistEntry.dropId, dropRun.id))
    .where(eq(waitlistEntry.emailNorm, who.email)).orderBy(asc(dropRun.number)) : [];
  return { ...who, orders, holds, consent };
}

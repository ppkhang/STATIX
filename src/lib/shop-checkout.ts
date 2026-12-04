// UCP checkouts (slice B): a group of holds taken for one buyer, kept or given back together.
// Every query is scoped to the account, so an id on its own opens nothing. Relative imports, so scripts can run this.
import { and, asc, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { address, edition, editionUnit, hold, shopCheckout, variant } from "../db/schema";
import { polledCatalog, polledDrop, type DropSnapshot } from "./catalogue";
import { extendHold, holdUnit, releaseHold } from "./holds";
import { allow } from "./rate-limit";
import { checkoutView, holdError, NO_ADDRESS, quote, shopProducts, type HeldLine, type QuoteBody, type ShopError } from "./shop-api";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
type Done = { ok: true; view: ReturnType<typeof checkoutView> } | { ok: false; error: ShopError };
const fail = (code: string, status: number, message: string): Done => ({ ok: false, error: { code, status, message } });
const NOT_FOUND = fail("NOT_FOUND", 404, "checkout not found");

async function held(checkoutId: string): Promise<HeldLine[]> {
  return db.select({
    editionId: edition.id, colour: variant.colour, priceVnd: edition.priceVnd, number: editionUnit.number, expiresAt: hold.expiresAt,
    live: sql<boolean>`${hold.status} = 'active' and ${hold.expiresAt} > now()`,
  }).from(hold)
    .innerJoin(edition, eq(hold.editionId, edition.id)).innerJoin(variant, eq(edition.variantId, variant.id))
    .innerJoin(editionUnit, eq(editionUnit.holdId, hold.id)).where(eq(hold.checkoutId, checkoutId)).orderBy(asc(edition.id));
}

/** The checkout's holds that are still running, with their ids. */
const running = (checkoutId: string) => db.select({ id: hold.id }).from(hold)
  .where(and(eq(hold.checkoutId, checkoutId), eq(hold.status, "active"), sql`${hold.expiresAt} > now()`));

async function mine(accountId: string, id: string) {
  if (!UUID.test(id)) return null;
  const [co] = await db.select().from(shopCheckout).where(and(eq(shopCheckout.id, id), eq(shopCheckout.accountId, accountId)));
  return co ?? null;
}

const viewOf = async (co: NonNullable<Awaited<ReturnType<typeof mine>>>): Promise<Done> =>
  ({ ok: true, view: checkoutView(co, await held(co.id)) });

/** All or nothing: if one unit can't be held, the ones already taken are given back. */
export async function createCheckout(accountId: string, clientId: string, body: QuoteBody, drop?: DropSnapshot | null, catalog?: DropSnapshot | null): Promise<Done> {
  if (drop === undefined) drop = await polledDrop(); // the current drop; a script can name another
  if (catalog === undefined) catalog = await polledCatalog(); // null unless CATALOG=1
  const priced = quote(shopProducts(drop, catalog), body);
  if ("error" in priced) return fail(priced.error.code, priced.error.code === "NOT_FOUND" ? 404 : 422, priced.error.message);
  // one source per order (K4): the lines are the catalog's or the drop's, never both
  const inCatalog = new Set(catalog?.editions.map((e) => e.id));
  const fromCatalog = priced.lines.map((l) => inCatalog.has(l.variant_id));
  if (fromCatalog.some(Boolean) && !fromCatalog.every(Boolean)) {
    return fail("INVALID_REQUEST", 422, "catalog items and drop items can't be bought together; check out one, then the other");
  }
  if (fromCatalog[0]) drop = catalog;
  if (!drop || !["early_access", "public"].includes(drop.state)) {
    const e = holdError(drop?.state === "sold_out" ? "soldOut" : drop?.state === "closed" ? "closed" : "notOpen");
    return fail(e.code, e.status, e.message);
  }
  if (!priced.in_stock) return fail(holdError("soldOut").code, 409, "not every unit asked for is left");
  const [to] = await db.select({ id: address.id }).from(address).where(and(eq(address.accountId, accountId), eq(address.isDefault, true)));
  if (!to) return fail(NO_ADDRESS.code, NO_ADDRESS.status, NO_ADDRESS.message);
  // holds are what a bot would hammer, so this is per account (the website allows the same, in checkout-actions)
  if (!(await allow(`hold:${accountId}`, 20, 600))) return fail("RATE_LIMITED", 429, "too many checkouts, try again in a few minutes");

  const [co] = await db.insert(shopCheckout).values({ accountId, clientId, region: String(body.region).trim() }).returning();
  for (const line of priced.lines) {
    const result = await holdUnit(accountId, line.variant_id, co.id);
    if (!result.ok) {
      for (const { id } of await running(co.id)) await releaseHold(accountId, id);
      await db.update(shopCheckout).set({ status: "released" }).where(eq(shopCheckout.id, co.id));
      const e = holdError(result.error);
      return fail(e.code, e.status, e.message);
    }
  }
  return viewOf(co);
}

/** One renewal (the website's one extension). Anything else, or a hold that has ended, is CHECKOUT_EXPIRED. */
export async function renewCheckout(accountId: string, id: string): Promise<Done> {
  const co = await mine(accountId, id);
  if (!co) return NOT_FOUND;
  const live = co.status === "open" ? await running(co.id) : [];
  if (!live.length) return fail("CHECKOUT_EXPIRED", 409, `checkout is ${co.status === "open" ? "expired" : co.status}`);
  for (const { id: holdId } of live) {
    if (!(await extendHold(accountId, holdId))) return fail("CHECKOUT_EXPIRED", 409, "this checkout was already renewed once");
  }
  return viewOf(co);
}

/** Gives every unit back. Asking twice is harmless. */
export async function releaseCheckout(accountId: string, id: string): Promise<Done> {
  const co = await mine(accountId, id);
  if (!co) return NOT_FOUND;
  if (co.status === "open") {
    for (const { id: holdId } of await running(co.id)) await releaseHold(accountId, holdId);
    await db.update(shopCheckout).set({ status: "released" }).where(and(eq(shopCheckout.id, co.id), eq(shopCheckout.status, "open")));
  }
  return viewOf((await mine(accountId, id))!);
}

import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { dropRun, edition, editionUnit, product, variant } from "@/db/schema";
import { catalogOn } from "./catalog-rules";
import { currentDrop, dropStatus, type DropState } from "./drop-status";

export type Edition = {
  id: string; slug: string; name: string; colour: string;
  size: number; left: number; priceVnd: number;
};

export type DropSnapshot = {
  number: number; name: string; state: DropState; serverNow: string;
  earlyAccessAt: string | null; publicAt: string | null; nextAt: string | null;
  editions: Edition[];
  /** Set on the catalog's snapshot only: no numbers, countdown or close, and its live address is /api/catalog. */
  catalog?: true;
};

/** One drop with its live counts, or the current one (drop-status.ts) when no number is given. Never the catalog. */
export async function getDrop(number?: number): Promise<DropSnapshot | null> {
  const found = await db.select().from(dropRun)
    .where(and(ne(dropRun.state, "draft"), eq(dropRun.kind, "drop"), number === undefined ? undefined : eq(dropRun.number, number)));
  const drop = number === undefined ? currentDrop(found, new Date()) : found[0];
  return drop ? snapshot(drop) : null;
}

/** The always-open catalog with its live counts; null unless CATALOG=1 (K7) or when it isn't seeded. */
export async function getCatalog(): Promise<DropSnapshot | null> {
  if (!catalogOn()) return null;
  const [drop] = await db.select().from(dropRun).where(and(ne(dropRun.state, "draft"), eq(dropRun.kind, "catalog")));
  return drop ? snapshot(drop) : null;
}

async function snapshot(drop: typeof dropRun.$inferSelect): Promise<DropSnapshot | null> {
  const editions = await db.select({
    id: edition.id, slug: product.slug, name: product.name,
    colour: variant.colour, size: edition.size, priceVnd: edition.priceVnd,
    // a hold that has run out counts as left straight away: nothing has to sweep it (holds.ts takes it over)
    left: sql<number>`count(${editionUnit.id}) filter (where ${editionUnit.status} = 'available' or (${editionUnit.status} = 'held' and ${editionUnit.heldUntil} <= now()))::int`,
  }).from(edition)
    .innerJoin(variant, eq(edition.variantId, variant.id))
    .innerJoin(product, eq(variant.productId, product.id))
    .leftJoin(editionUnit, eq(editionUnit.editionId, edition.id))
    .where(eq(edition.dropId, drop.id))
    .groupBy(edition.id, product.id, variant.id)
    .orderBy(asc(product.sort), asc(variant.colour));

  const now = new Date();
  const status = dropStatus(drop, now, editions.reduce((sum, e) => sum + e.left, 0));
  if (!status) return null;
  return {
    number: drop.number, name: drop.name, state: status.state, serverNow: now.toISOString(),
    earlyAccessAt: drop.earlyAccessAt?.toISOString() ?? null,
    publicAt: drop.publicAt?.toISOString() ?? null,
    nextAt: status.nextAt?.toISOString() ?? null,
    editions,
    ...(drop.kind === "catalog" && { catalog: true as const }),
  };
}

const SHARED_MS = 1000; // with the 3 s poll, still inside NFR-004's 5 s
const shared = new Map<number | undefined, { until: number; drop: Promise<DropSnapshot | null> }>();

/**
 * getDrop() for the polled counts: everyone asking within a second shares one count of the units. Only for showing;
 * buying reads the database itself. The clock is read fresh, since browsers set theirs by it.
 * shortcut: per server process, so each instance counts once a second.
 */
export const polledDrop = (number?: number) => polledShared(number, () => getDrop(number));

// key 0 is the catalog: getDrop never gets a 0 (parseDropNumber), so it can't clash
async function polledShared(key: number | undefined, get: () => Promise<DropSnapshot | null>): Promise<DropSnapshot | null> {
  let held = shared.get(key);
  if (!held || held.until <= Date.now()) {
    const made = { until: Date.now() + SHARED_MS, drop: get() };
    shared.set(key, (held = made));
    // nothing found, or the query failed: don't keep it
    const forget = () => { if (shared.get(key) === made) shared.delete(key); };
    made.drop.then((found) => { if (!found) forget(); }, forget);
  }
  const drop = await held.drop;
  // an opening or the close has passed since this was counted: its state is out of date, so count again
  if (drop?.nextAt && Date.parse(drop.nextAt) <= Date.now()) {
    if (shared.get(key) === held) shared.delete(key);
    return polledShared(key, get);
  }
  return drop && { ...drop, serverNow: new Date().toISOString() };
}

/** getCatalog() shared the same way as polledDrop(). */
export const polledCatalog = () => polledShared(0, getCatalog);

/** "001" -> 1; anything that is not a small positive number -> null. */
export const parseDropNumber = (raw: string) => (/^\d{1,6}$/.test(raw) && Number(raw) > 0 ? Number(raw) : null);

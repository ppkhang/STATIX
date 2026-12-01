// A7: who is waiting, by day and signup source, and the CSV export (FR-027). People who left are in neither.
// The role check is here, with the data, and an export is written to the audit log: it takes addresses out.
// Relative imports, so scripts/check-drops.ts can run this outside Next.
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { dropRun, waitlistEntry } from "../db/schema";
import { audit, can, type Staff } from "./staff";
import { csv } from "./waitlist-rules";

export type WaitlistFilter = { drop?: number; product?: string; from?: Date; before?: Date };

// the times go in as text with their zone: a raw sql`` value skips the column's own date conversion
const matching = ({ drop, product, from, before }: WaitlistFilter) => and(
  ne(waitlistEntry.status, "left"),
  drop ? eq(dropRun.number, drop) : undefined,
  product ? sql`${product} = any(${waitlistEntry.interests})` : undefined,
  from ? sql`${waitlistEntry.createdAt} >= ${from.toISOString()}` : undefined,
  before ? sql`${waitlistEntry.createdAt} < ${before.toISOString()}` : undefined,
);

/** One row per signup day (Vietnam) and source, newest day first, with what those people ticked. */
export async function waitlistGroups(actor: Staff, filter: WaitlistFilter = {}) {
  if (!can(actor.role, "waitlist")) return null;
  const rows = await db.select({
    day: sql<string>`to_char(${waitlistEntry.createdAt} at time zone 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
    source: sql<string | null>`${waitlistEntry.source}->>'utm_source'`,
    status: waitlistEntry.status, marketing: waitlistEntry.marketingConsent, interests: waitlistEntry.interests,
  }).from(waitlistEntry).innerJoin(dropRun, eq(waitlistEntry.dropId, dropRun.id)).where(matching(filter));
  // shortcut: grouped here, reading one row per signup; group in SQL once the list is in the hundreds of thousands
  const groups = new Map<string, { day: string; source: string | null; signups: number; confirmed: number; marketing: number; products: Record<string, number> }>();
  for (const row of rows) {
    const key = JSON.stringify([row.day, row.source]);
    const group = groups.get(key) ?? { day: row.day, source: row.source, signups: 0, confirmed: 0, marketing: 0, products: {} };
    group.signups++;
    // "invited" is a confirmed person who has been sent their invite
    if (row.status !== "pending") {
      group.confirmed++;
      if (row.marketing) group.marketing++;
    }
    for (const slug of row.interests) group.products[slug] = (group.products[slug] ?? 0) + 1;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.day.localeCompare(a.day) || b.signups - a.signups);
}

/**
 * One line per signup. Phone numbers stay out: nothing needs them yet. "marketing_consent" is yes only once the
 * address is confirmed, so an address someone else typed can't be mailed from this file.
 */
export async function exportWaitlist(actor: Staff, filter: WaitlistFilter = {}): Promise<string | null> {
  if (!can(actor.role, "waitlist")) return null;
  return db.transaction(async (tx) => {
    const rows = await tx.select({ entry: waitlistEntry, drop: dropRun.number }).from(waitlistEntry)
      .innerJoin(dropRun, eq(waitlistEntry.dropId, dropRun.id)).where(matching(filter))
      .orderBy(asc(dropRun.number), asc(waitlistEntry.createdAt));
    const tag = (value: unknown, key: string) => (value as Record<string, string> | null)?.[key] ?? "";
    const lines = rows.map(({ entry, drop }) => [
      entry.emailNorm, String(drop), entry.status, entry.createdAt.toISOString(), entry.confirmedAt?.toISOString() ?? "",
      entry.interests.join(" "), tag(entry.source, "utm_source"), tag(entry.source, "utm_medium"), tag(entry.source, "utm_campaign"),
      entry.marketingConsent && entry.status !== "pending" ? "yes" : "no",
    ]);
    await audit({
      adminId: actor.id, entity: "waitlist", entityId: filter.drop ? String(filter.drop) : "all", action: "export",
      newValue: { ...filter, rows: lines.length },
    }, tx);
    return csv([["email", "drop", "status", "signed_up", "confirmed", "interests", "utm_source", "utm_medium", "utm_campaign", "marketing_consent"], ...lines]);
  });
}

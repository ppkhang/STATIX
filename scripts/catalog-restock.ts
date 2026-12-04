// Adds units to a catalog item (docs/CATALOG_PLAN.md, K5). Catalog only: a drop's edition size stays frozen once it is public.
// New units are numbered after the last one, so nothing already held or sold changes.
// Run: npm run catalog:restock -- <slug> <count>
import { and, eq, sql } from "drizzle-orm";
import { db } from "../src/db";
import { dropRun, edition, editionUnit, product, variant } from "../src/db/schema";
import { audit } from "../src/lib/staff";

const MAX = 10_000; // one run; a typo of 1e9 would otherwise fill the table

async function main() {
  const [slug, raw] = process.argv.slice(2);
  const count = Number(raw);
  if (!slug || !Number.isInteger(count) || count < 1 || count > MAX) throw new Error(`Usage: npm run catalog:restock -- <slug> <count 1 to ${MAX}>`);

  const added = await db.transaction(async (tx) => {
    const [row] = await tx.select({ id: edition.id, size: edition.size }).from(edition)
      .innerJoin(dropRun, eq(edition.dropId, dropRun.id))
      .innerJoin(variant, eq(edition.variantId, variant.id))
      .innerJoin(product, eq(variant.productId, product.id))
      .where(and(eq(dropRun.kind, "catalog"), eq(product.slug, slug)))
      .for("update", { of: edition });
    if (!row) throw new Error(`No catalog item "${slug}". The drop's items can't be restocked.`);
    // numbers continue after the highest one ever made, so a retired number is never reused
    const [{ last }] = await tx.select({ last: sql<number>`coalesce(max(${editionUnit.number}), 0)::int` }).from(editionUnit).where(eq(editionUnit.editionId, row.id));
    await tx.execute(sql`insert into ${editionUnit} (edition_id, number) select ${row.id}::uuid, n from generate_series(${last + 1}::int, ${last + count}::int) as n`);
    await tx.update(edition).set({ size: row.size + count }).where(eq(edition.id, row.id));
    await audit({
      adminId: null, entity: "edition", entityId: row.id, action: "restock",
      oldValue: { size: row.size }, newValue: { size: row.size + count }, reason: "npm run catalog:restock",
    }, tx);
    return { from: last + 1, to: last + count, size: row.size + count };
  });
  console.log(`${slug}: added units ${added.from} to ${added.to}; the item now has ${added.size}`);
}

main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); process.exit(1); });

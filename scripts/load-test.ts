// Drop-day load on this machine: browsers polling the live counts, then a rush of buyers on one short run.
// The numbers describe this machine only, not production capacity.
// Run: npm run build && npx next start -H 127.0.0.1 -p 3100, then npm run check:load -- http://127.0.0.1:3100
// Options: --clients=300 --seconds=60. Without a URL only the rush runs.
// Makes its own drop (number 900_995: a later drop, so never the current one) and test accounts, and removes them after.
// Refuses to run against a database or a server that isn't on this machine.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, like, sql } from "drizzle-orm";
import { db } from "../src/db";
import { account, address, customerOrder, dropRun, edition, editionUnit, hold, orderLine, payment, refund, tier, variant } from "../src/db/schema";
import { holdUnit } from "../src/lib/holds";
import { onThisMachine } from "../src/lib/local-only";
import { confirmPayment, findPayment, startPayment } from "../src/lib/payments";

const TEST_DROP = 900_995;
const UNITS = 20;
const BUYERS = 400;
const MAIL = "@load.statix.test";
const POLL_MS = 3000;
const hour = 3_600_000;

const option = (name: string, fallback: number) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1] ?? fallback);
const base = process.argv.slice(2).find((a) => a.startsWith("http"));
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function cleanUp() {
  const [drop] = await db.select().from(dropRun).where(eq(dropRun.number, TEST_DROP));
  const editions = drop ? (await db.select({ id: edition.id }).from(edition).where(eq(edition.dropId, drop.id))).map((e) => e.id) : [];
  const units = editions.length ? (await db.select({ id: editionUnit.id }).from(editionUnit).where(inArray(editionUnit.editionId, editions))).map((u) => u.id) : [];
  const orders = units.length ? [...new Set((await db.select({ id: orderLine.orderId }).from(orderLine).where(inArray(orderLine.editionUnitId, units))).map((l) => l.id))] : [];
  if (orders.length) {
    const paid = (await db.select({ id: payment.id }).from(payment).where(inArray(payment.orderId, orders))).map((p) => p.id);
    if (paid.length) await db.delete(refund).where(inArray(refund.paymentId, paid));
    await db.delete(payment).where(inArray(payment.orderId, orders));
    await db.delete(orderLine).where(inArray(orderLine.orderId, orders));
    await db.delete(customerOrder).where(inArray(customerOrder.id, orders));
  }
  if (editions.length) {
    await db.delete(editionUnit).where(inArray(editionUnit.editionId, editions));
    await db.delete(hold).where(inArray(hold.editionId, editions));
    await db.delete(edition).where(inArray(edition.id, editions));
  }
  if (drop) await db.delete(dropRun).where(eq(dropRun.id, drop.id));
  await db.delete(account).where(like(account.email, `%${MAIL}`)); // addresses go with them
}

const percentile = (sorted: number[], p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length * p) / 100))] ?? 0);

/** How many database connections are open, other than the one asking. */
async function connections() {
  const result = await db.execute<{ n: number }>(sql`select count(*)::int as n from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()`);
  return result.rows[0].n;
}

/** Each client polls like useLiveDrop does: wait for the answer, then 3 s. */
async function polling(url: string, clients: number, seconds: number) {
  const times: number[] = [];
  const pages: number[] = [];
  const failures = new Map<string, number>();
  let peak = 0;
  const end = Date.now() + seconds * 1000;
  const hit = async (path: string, into: number[]) => {
    const started = performance.now();
    try {
      const response = await fetch(url + path, { cache: "no-store", signal: AbortSignal.timeout(5000) }); // the browser's limit
      await response.arrayBuffer();
      if (!response.ok) throw new Error(`status ${response.status}`);
      into.push(performance.now() - started);
    } catch (error) {
      const why = (error as Error).name === "TimeoutError" ? "over 5 s" : (error as Error & { cause?: { code?: string } }).cause?.code ?? (error as Error).message;
      failures.set(why, (failures.get(why) ?? 0) + 1);
    }
  };
  const client = async (i: number) => {
    await sleep((i / clients) * POLL_MS);
    if (i % 10 === 0) await hit("/drop/001", pages); // one in ten also loads the page
    while (Date.now() < end) {
      await hit("/api/drops/001", times);
      await sleep(POLL_MS);
    }
  };
  const watch = setInterval(() => void connections().then((n) => { peak = Math.max(peak, n); }), 1000);
  await Promise.all(Array.from({ length: clients }, (_, i) => client(i)));
  clearInterval(watch);
  for (const [label, list] of [["counts", times], ["drop page", pages]] as const) {
    list.sort((a, b) => a - b);
    console.log(`  ${label}: ${list.length} answered, p50 ${percentile(list, 50)} ms, p95 ${percentile(list, 95)} ms, slowest ${percentile(list, 100)} ms`);
  }
  console.log(`  ${(times.length / seconds).toFixed(0)} count requests a second; peak database connections ${peak}`);
  console.log(`  failures: ${failures.size ? [...failures].map(([why, n]) => `${why} x${n}`).join(", ") : "none"}`);
}

/** Everyone presses Buy at once; whoever gets a unit presses Pay, and each payment is reported twice at once. */
async function rush() {
  const [drop] = await db.insert(dropRun).values({
    number: TEST_DROP, name: "Load check", state: "scheduled",
    earlyAccessAt: new Date(Date.now() - 2 * hour), publicAt: new Date(Date.now() - hour),
  }).returning();
  const [anyVariant] = await db.select().from(variant).limit(1);
  const [run] = await db.insert(edition).values({ dropId: drop.id, variantId: anyVariant.id, size: UNITS, priceVnd: 1000, perPersonCap: 1 }).returning();
  await db.insert(editionUnit).values(Array.from({ length: UNITS }, (_, i) => ({ editionId: run.id, number: i + 1 })));
  const [member] = await db.select().from(tier).where(eq(tier.code, "member"));
  const buyers = (await db.insert(account).values(Array.from({ length: BUYERS }, (_, i) => ({
    email: `buyer${i}${MAIL}`, emailVerified: true, phone: `+8400007${String(i).padStart(4, "0")}`, phoneVerified: true, tierId: member.id,
  }))).returning({ id: account.id })).map((a) => a.id);
  await db.insert(address).values(buyers.map((accountId) => ({
    accountId, recipient: "Test", province: "Hà Nội", ward: "Ward 1", street: "1 Test Street", receiverPhone: "+84912345678", isDefault: true,
  })));

  const errors = new Map<string, number>();
  const times: number[] = [];
  let paid = 0;
  const buy = async (who: string) => {
    const started = performance.now();
    const got = await holdUnit(who, run.id);
    times.push(performance.now() - started);
    if (!got.ok) return assert.equal(got.error, "soldOut");
    const pay = await startPayment(who, "momo", randomUUID());
    assert.ok(pay.ok, JSON.stringify(pay));
    const { amountVnd } = (await findPayment(who, pay.txn))!;
    const reports = await Promise.all([confirmPayment(pay.txn, amountVnd, "success"), confirmPayment(pay.txn, amountVnd, "success")]);
    paid += reports.filter((r) => r.result === "paid" && r.first).length;
  };
  const started = Date.now();
  for (const result of await Promise.allSettled(buyers.map(buy))) {
    if (result.status === "fulfilled") continue;
    const reason = result.reason as Error & { code?: string; cause?: { code?: string } };
    const why = reason.cause?.code ?? reason.code ?? reason.message.slice(0, 120);
    errors.set(why, (errors.get(why) ?? 0) + 1);
  }
  times.sort((a, b) => a - b);
  console.log(`  ${BUYERS} buyers, ${UNITS} units: done in ${((Date.now() - started) / 1000).toFixed(1)} s; answer to Buy p50 ${percentile(times, 50)} ms, p95 ${percentile(times, 95)} ms`);
  console.log(`  errors that reached a buyer: ${errors.size ? [...errors].map(([why, n]) => `${why} x${n}`).join(", ") : "none"} (40P01 is a deadlock, 40001 a serialisation failure)`);

  const sold = await db.select().from(editionUnit).where(and(eq(editionUnit.editionId, run.id), eq(editionUnit.status, "sold")));
  const orders = await db.select().from(customerOrder).where(and(inArray(customerOrder.accountId, buyers), eq(customerOrder.status, "paid")));
  assert.equal(errors.size, 0, "no buyer got an error");
  assert.deepEqual([sold.length, orders.length, paid], [UNITS, UNITS, UNITS], "sold, paid orders and confirmations");
  console.log(`  ok  never oversold: ${sold.length} sold, ${orders.length} paid orders`);
}

async function main() {
  if (!onThisMachine(process.env.DATABASE_URL)) throw new Error("Refusing to run: DATABASE_URL isn't on this machine");
  if (base && !onThisMachine(base)) throw new Error("Refusing to run: only a server on this machine");
  await cleanUp();
  if (base) {
    const clients = option("clients", 300), seconds = option("seconds", 60);
    console.log(`Polling: ${clients} clients for ${seconds} s against ${base}`);
    await polling(base, clients, seconds);
  }
  console.log("Rush");
  await rush();
}

main()
  .then(() => console.log("Load check passed"), (error) => { console.error(error); process.exitCode = 1; })
  .finally(async () => { await cleanUp(); process.exit(process.exitCode ?? 0); });

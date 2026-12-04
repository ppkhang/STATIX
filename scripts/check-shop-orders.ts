// Proves UCP checkouts against a real Postgres: all or nothing, a lapsed hold frees its unit, website and UCP holds stay
// apart, and nobody reaches another account's checkout. Later slices add the order and cancel parts here.
// Run: npm run check:shop-orders
// Makes its own drop (number 900_997, never the current one) and test accounts, and removes them after.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { and, eq, inArray, isNull, like, or, sql } from "drizzle-orm";
import { db } from "../src/db";
import { account, address, customerOrder, dropRun, edition, editionUnit, hold, orderLine, payment, refund, shopCheckout, tier, variant } from "../src/db/schema";
import { getCatalog, getDrop } from "../src/lib/catalogue";
import { activeHolds, holdUnit, releaseHold } from "../src/lib/holds";
import { confirmPayment, startPayment } from "../src/lib/payments";
import { cancelByNo, orderByKey, orderByNo, placeOrder } from "../src/lib/shop-orders";
import { createCheckout, releaseCheckout, renewCheckout } from "../src/lib/shop-checkout";

const TEST_DROP = 900_997;
const MAIL = "@shoporders.statix.test";
const hour = 3_600_000;

async function cleanUp() {
  const [drop] = await db.select().from(dropRun).where(eq(dropRun.number, TEST_DROP));
  const people = (await db.select({ id: account.id }).from(account).where(like(account.email, `%${MAIL}`))).map((a) => a.id);
  if (people.length) {
    // the seeded catalog's units that these accounts held or bought go back on sale (part 5 uses the real catalog)
    await db.update(editionUnit).set({ status: "available", holdId: null, heldUntil: null })
      .where(or(
        inArray(editionUnit.holdId, db.select({ id: hold.id }).from(hold).where(inArray(hold.accountId, people))),
        inArray(editionUnit.id, db.select({ id: orderLine.editionUnitId }).from(orderLine)
          .innerJoin(customerOrder, eq(orderLine.orderId, customerOrder.id)).where(inArray(customerOrder.accountId, people))),
      ));
    const orders = (await db.select({ id: customerOrder.id }).from(customerOrder).where(inArray(customerOrder.accountId, people))).map((o) => o.id);
    if (orders.length) {
      const pays = (await db.select({ id: payment.id }).from(payment).where(inArray(payment.orderId, orders))).map((p) => p.id);
      if (pays.length) await db.delete(refund).where(inArray(refund.paymentId, pays));
      await db.delete(payment).where(inArray(payment.orderId, orders));
      await db.delete(orderLine).where(inArray(orderLine.orderId, orders));
      await db.delete(customerOrder).where(inArray(customerOrder.id, orders));
    }
  }
  if (drop) {
    const editions = (await db.select({ id: edition.id }).from(edition).where(eq(edition.dropId, drop.id))).map((e) => e.id);
    if (editions.length) {
      await db.delete(editionUnit).where(inArray(editionUnit.editionId, editions));
      await db.delete(hold).where(inArray(hold.editionId, editions));
      await db.delete(edition).where(inArray(edition.id, editions));
    }
    await db.delete(dropRun).where(eq(dropRun.id, drop.id));
  }
  if (people.length) {
    await db.delete(hold).where(inArray(hold.accountId, people));
    await db.delete(shopCheckout).where(inArray(shopCheckout.accountId, people));
    await db.delete(account).where(inArray(account.id, people));
  }
}

async function main() {
  const host = new URL(process.env.DATABASE_URL!).hostname;
  if (!["localhost", "127.0.0.1"].includes(host)) throw new Error(`Refusing to run against ${host}: this creates and deletes rows`);
  await cleanUp();
  const current = (await getDrop())?.number;
  const [drop] = await db.insert(dropRun).values({
    number: TEST_DROP, name: "Shop orders check", state: "scheduled",
    earlyAccessAt: new Date(Date.now() - 2 * hour), publicAt: new Date(Date.now() - hour),
  }).returning();
  const variants = await db.select().from(variant);
  const [va, vb] = [variants[0], variants.find((v) => v.productId !== variants[0].productId)!];
  const vw = variants.find((v) => v.productId !== va.productId && v.productId !== vb.productId)!;
  const [ea] = await db.insert(edition).values({ dropId: drop.id, variantId: va.id, size: 3, priceVnd: 1000, perPersonCap: 1 }).returning();
  const [eb] = await db.insert(edition).values({ dropId: drop.id, variantId: vb.id, size: 2, priceVnd: 2000, perPersonCap: 1 }).returning();
  const [ec] = await db.insert(edition).values({ dropId: drop.id, variantId: vw.id, size: 2, priceVnd: 500, perPersonCap: 1 }).returning();
  for (const e of [ea, eb, ec]) await db.insert(editionUnit).values(Array.from({ length: e.size }, (_, i) => ({ editionId: e.id, number: i + 1 })));
  const [member] = await db.select().from(tier).where(eq(tier.code, "member"));
  const make = async (name: string, withAddress = true) => {
    const [a] = await db.insert(account).values({ email: name + MAIL, emailVerified: true, phone: `+8400001${Math.floor(Math.random() * 1e5)}`, phoneVerified: true, tierId: member.id }).returning();
    if (withAddress) await db.insert(address).values({ accountId: a.id, recipient: name, province: "Ho Chi Minh", ward: "W1", street: "1 Test St", receiverPhone: "+84900000000", isDefault: true });
    return a.id;
  };
  const [ada, bob, cy] = [await make("ada"), await make("bob"), await make("cy", false)];
  const snapshot = async () => (await getDrop(TEST_DROP))!;
  const buy = async (who: string, ...ids: string[]) => createCheckout(who, "ucp", { items: ids.map((variant_id) => ({ variant_id, quantity: 1 })), region: "HCM" }, await snapshot());
  const free = async (e: { id: string }) => (await db.select().from(editionUnit).where(and(eq(editionUnit.editionId, e.id), eq(editionUnit.status, "available")))).length;
  const ok = (message: string) => console.log(`  ok  ${message}`);
  const refused = (r: Awaited<ReturnType<typeof buy>>, code: string) => { assert.ok(!r.ok, "expected a refusal"); assert.equal(r.error.code, code); };
  assert.equal((await getDrop())?.number, current, "the test drop must never become the current one");

  // all or nothing: ada already holds B on the website, so B is refused after A was taken, and A goes back
  const website = await holdUnit(ada, eb.id);
  assert.ok(website.ok);
  refused(await buy(ada, ea.id, eb.id), "CAP_REACHED");
  assert.equal(await free(ea), 3);
  assert.equal(await free(eb), 1);
  assert.deepEqual(await db.select().from(hold).where(and(eq(hold.accountId, ada), eq(hold.status, "active"), eq(hold.editionId, ea.id))), []);
  const [still] = await db.select().from(hold).where(eq(hold.id, website.holdId));
  assert.equal(still.status, "active");
  assert.equal(still.checkoutId, null);
  ok("one line refused: the other unit went back, and the website hold was not taken over");

  const siteSees = await activeHolds(ada);
  assert.equal(siteSees.length, 1);
  await releaseHold(ada, website.holdId);

  const made = await buy(ada, ea.id, eb.id);
  assert.ok(made.ok);
  assert.equal(made.view.lines.length, 2);
  assert.equal(made.view.subtotal, 3000);
  assert.equal(made.view.hold.held, true);
  assert.equal((await activeHolds(ada)).length, 0);
  assert.deepEqual((await holdUnit(ada, ea.id)), { ok: false, error: "cap" });
  ok("a checkout holds both units, and the website's cart doesn't show them or take them over");

  const first = await renewCheckout(ada, made.view.id);
  assert.ok(first.ok);
  refused(await renewCheckout(ada, made.view.id), "CHECKOUT_EXPIRED");
  ok("one renewal, then CHECKOUT_EXPIRED");

  refused(await renewCheckout(bob, made.view.id) as never, "NOT_FOUND");
  const stranger = await releaseCheckout(bob, made.view.id);
  refused(stranger, "NOT_FOUND");
  assert.equal(await free(ea), 2);
  ok("another account can't renew or release it");

  const gone = await releaseCheckout(ada, made.view.id);
  assert.ok(gone.ok && gone.view.status === "released");
  assert.ok((await releaseCheckout(ada, made.view.id)).ok);
  assert.equal(await free(ea), 3);
  assert.equal(await free(eb), 2);
  ok("release frees the units, and asking twice is harmless");

  const lapsing = await buy(ada, ea.id);
  assert.ok(lapsing.ok);
  const past = new Date(Date.now() - 1000);
  await db.update(hold).set({ expiresAt: past }).where(and(eq(hold.accountId, ada), eq(hold.status, "active")));
  await db.update(editionUnit).set({ heldUntil: past }).where(and(eq(editionUnit.editionId, ea.id), eq(editionUnit.status, "held")));
  assert.equal((await snapshot()).editions.find((e) => e.id === ea.id)!.left, 3);
  const after = await releaseCheckout(ada, lapsing.view.id);
  assert.ok(after.ok);
  const taken = await buy(bob, ea.id);
  assert.ok(taken.ok);
  assert.equal(taken.view.lines[0].unit_number, 1);
  ok("a lapsed hold counts as left at once, and the next buyer gets the unit");
  await releaseCheckout(bob, taken.view.id);

  refused(await buy(cy, ea.id), "NOT_ELIGIBLE");
  refused(await createCheckout(ada, "ucp", { items: [{ variant_id: ea.id, quantity: 1 }], region: "HCM" }, { ...(await snapshot()), state: "scheduled" }), "NOT_OPEN");
  refused(await createCheckout(ada, "ucp", { items: [{ variant_id: ea.id, quantity: 2 }], region: "HCM" }, await snapshot()), "INVALID_REQUEST");
  refused(await createCheckout(ada, "ucp", { items: [{ variant_id: "nope", quantity: 1 }], region: "HCM" }, await snapshot()), "NOT_FOUND");
  ok("no default address, an unopened drop, two of one product and an unknown variant are each refused with their own code");

  // ---- part 2: placing and reading orders ----
  const APP = "http://localhost:3000";
  const placed = async (who: string, id: string, key: string) => placeOrder(who, id, key, APP);
  const c1 = await buy(ada, ea.id), c2 = await buy(ada, eb.id);
  assert.ok(c1.ok && c2.ok);
  const o1 = await placed(ada, c1.view.id, "key-1");
  assert.ok(o1.ok);
  assert.equal(o1.view.status, "pending_payment");
  assert.equal(o1.view.payment_status, "pending");
  assert.match(o1.view.payment_url!, /\/pay\/mock\//);
  assert.ok(o1.view.payment_deadline && Date.parse(o1.view.payment_deadline) > Date.now() + 10 * 60_000, "the extension is the payment window");
  assert.equal(o1.view.total, 1000 + o1.view.shipping_fee);
  const again = await placed(ada, c1.view.id, "key-1");
  assert.ok(again.ok && again.view.id === o1.view.id);
  assert.equal((await db.select().from(customerOrder).where(eq(customerOrder.accountId, ada))).length, 1);
  ok("placing twice with one key gives the same order, and one order exists");

  const other = await placed(ada, c2.view.id, "key-1");
  refused(other as never, "IDEMPOTENCY_CONFLICT");
  const o2 = await placed(ada, c2.view.id, "key-2");
  assert.ok(o2.ok && o2.view.id !== o1.view.id);
  const states = (await db.select({ s: customerOrder.status }).from(customerOrder).where(eq(customerOrder.accountId, ada))).map((r) => r.s);
  assert.deepEqual(states, ["pending", "pending"]);
  ok("a key for another checkout is refused, and two open checkouts don't cancel each other");

  const webHold = await holdUnit(ada, ec.id);
  assert.ok(webHold.ok);
  const web = await startPayment(ada, "vnpay", "web-key");
  assert.ok(web.ok);
  const mine = await db.select({ s: customerOrder.status, c: customerOrder.checkoutId }).from(customerOrder).where(eq(customerOrder.accountId, ada));
  assert.equal(mine.length, 3);
  assert.equal(mine.filter((r) => r.s === "pending").length, 3, "the website's payment left the UCP orders alone");
  const webOrderLines = await db.select().from(orderLine).innerJoin(customerOrder, eq(orderLine.orderId, customerOrder.id)).where(and(eq(customerOrder.accountId, ada), eq(customerOrder.paymentMethod, "vnpay"), isNull(customerOrder.checkoutId)));
  assert.equal(webOrderLines.length, 1);
  const [webOrder] = await db.select({ no: customerOrder.orderNo }).from(customerOrder).where(and(eq(customerOrder.accountId, ada), isNull(customerOrder.checkoutId)));
  refused((await orderByNo(ada, webOrder.no, APP)) as never, "NOT_FOUND");
  ok("the website's Pay took only its own hold, and its order is invisible to the UCP API");

  const paidTxn = o1.view.payment_url!.split("/").pop()!;
  const outcome = await confirmPayment(paidTxn, o1.view.total, "success");
  assert.equal(outcome.result, "paid");
  const afterPay = await orderByNo(ada, o1.view.id, APP);
  assert.ok(afterPay.ok && afterPay.view.status === "placed" && afterPay.view.payment_status === "succeeded" && afterPay.view.payment_url === null);
  const byKey = await orderByKey(ada, "key-1", APP);
  assert.ok(byKey.ok && byKey.view.id === o1.view.id);
  refused((await orderByKey(bob, "key-1", APP)) as never, "NOT_FOUND");
  refused((await orderByNo(bob, o1.view.id, APP)) as never, "NOT_FOUND");
  refused((await orderByKey(ada, "no-such-key", APP)) as never, "NOT_FOUND");
  ok("paying turns it into placed; lookup by key works; another account sees nothing");

  const lapsedAt = new Date(Date.now() - 1000);
  await db.update(hold).set({ expiresAt: lapsedAt }).where(and(eq(hold.accountId, ada), eq(hold.status, "active")));
  await db.update(editionUnit).set({ heldUntil: lapsedAt }).where(and(eq(editionUnit.editionId, eb.id), eq(editionUnit.status, "held")));
  const expired = await orderByNo(ada, o2.view.id, APP);
  assert.ok(expired.ok && expired.view.status === "cancelled", "an unpaid order that ran out reads as cancelled");
  assert.equal((await orderByNo(ada, o1.view.id, APP) as { view: { status: string } }).view.status, "placed", "a paid order is not touched by expiry");
  ok("an unpaid order whose hold ran out reads as cancelled, and a paid one doesn't change");

  const [none] = await db.select({ n: customerOrder.id }).from(customerOrder).where(eq(customerOrder.orderNo, "ST-NOPE"));
  assert.equal(none, undefined);
  const dead = await placed(ada, c2.view.id, "key-3");
  refused(dead as never, "CHECKOUT_EXPIRED");
  ok("placing an order on a checkout whose units were lost is CHECKOUT_EXPIRED");

  // ---- part 3: cancelling ----
  const stock = async (e: { id: string }, status: string) => (await db.select().from(editionUnit).where(and(eq(editionUnit.editionId, e.id), eq(editionUnit.status, status as "sold")))).length;
  const cancel = (who: string, no: string, key: string, unpaidOnly: boolean) => cancelByNo(who, no, key, unpaidOnly, APP);
  const soldBefore = await stock(ea, "sold"), retiredBefore = await stock(ea, "retired");

  const k1 = await buy(bob, ea.id);
  assert.ok(k1.ok);
  const unpaid = await placed(bob, k1.view.id, "bob-key-1");
  assert.ok(unpaid.ok);
  const freeBefore = await free(ea);
  const gone1 = await cancel(bob, unpaid.view.id, "cancel-1", true);
  assert.ok(gone1.ok && gone1.body.order.status === "cancelled" && gone1.body.refund_ref === null);
  assert.equal(await free(ea), freeBefore + 1);
  assert.equal((await db.select().from(hold).where(and(eq(hold.accountId, bob), eq(hold.status, "active")))).length, 0);
  const [oldTry] = await db.select({ s: payment.status }).from(payment).where(eq(payment.providerTxnId, unpaid.view.payment_url!.split("/").pop()!));
  assert.equal(oldTry.s, "cancelled");
  const same = await cancel(bob, unpaid.view.id, "cancel-1", true);
  assert.ok(same.ok && same.body.order.status === "cancelled");
  assert.equal(await free(ea), freeBefore + 1);
  assert.ok(!(await cancel(bob, o1.view.id, "cancel-1", true)).ok);
  ok("cancel before paying: the number is back on sale at once, the old pay page is dead, a repeated key answers the same");

  const k2 = await buy(bob, ea.id);
  assert.ok(k2.ok);
  const toPay = await placed(bob, k2.view.id, "bob-key-2");
  assert.ok(toPay.ok);
  assert.equal((await confirmPayment(toPay.view.payment_url!.split("/").pop()!, toPay.view.total, "success")).result, "paid");
  const refusedPaid = await cancel(bob, toPay.view.id, "cancel-2", true);
  assert.ok(!refusedPaid.ok && refusedPaid.error.code === "ORDER_PAID");
  assert.equal((await orderByNo(bob, toPay.view.id, APP) as { view: { status: string } }).view.status, "placed");
  const strangers = await cancel(ada, toPay.view.id, "cancel-x", false);
  assert.ok(!strangers.ok && strangers.error.code === "NOT_FOUND");
  const siteOrder = await cancel(ada, webOrder.no, "cancel-y", false);
  assert.ok(!siteOrder.ok && siteOrder.error.code === "NOT_FOUND");
  ok("a paid order is refused with ORDER_PAID when only_if_unpaid, and nobody else can cancel it, nor a website order");

  const paidCancel = await cancel(bob, toPay.view.id, "cancel-3", false);
  assert.ok(paidCancel.ok && paidCancel.body.order.status === "cancelled" && paidCancel.body.refund_ref);
  assert.equal(await stock(ea, "retired"), retiredBefore + 1);
  assert.equal(await stock(ea, "sold"), soldBefore, "cancelling did not leave a sold number behind");
  const [due] = await db.select().from(refund).innerJoin(payment, eq(refund.paymentId, payment.id)).where(eq(payment.orderId, (await db.select({ id: customerOrder.id }).from(customerOrder).where(eq(customerOrder.orderNo, toPay.view.id)))[0].id));
  assert.equal(due.refund.amountVnd, toPay.view.total);
  const again3 = await cancel(bob, toPay.view.id, "cancel-3", false);
  assert.ok(again3.ok && again3.body.refund_ref === paidCancel.body.refund_ref);
  assert.equal((await db.select().from(refund).innerJoin(payment, eq(refund.paymentId, payment.id)).where(eq(payment.orderId, due.payment.orderId))).length, 1);
  ok("cancel after paying: the number is retired, one refund is owed for the full amount, a repeat adds nothing");

  const [shipped] = await db.select({ id: customerOrder.id }).from(customerOrder).where(eq(customerOrder.orderNo, o1.view.id));
  await db.update(customerOrder).set({ status: "shipped" }).where(eq(customerOrder.id, shipped.id));
  const late = await cancel(ada, o1.view.id, "cancel-4", false);
  assert.ok(!late.ok && late.error.code === "CANNOT_CANCEL");
  ok("a shipped order can't be cancelled");

  // ---- part 4: the last unit ----
  const spare = variants.find((v) => ![va, vb, vw].some((x) => x.productId === v.productId)) ?? variants.find((v) => v.id !== va.id && v.id !== vb.id && v.id !== vw.id)!;
  const [last] = await db.insert(edition).values({ dropId: drop.id, variantId: spare.id, size: 1, priceVnd: 700, perPersonCap: 1 }).returning();
  await db.insert(editionUnit).values({ editionId: last.id, number: 1 });
  const agents = await Promise.all(Array.from({ length: 10 }, (_, i) => make(`racer${i}`)));
  for (let round = 1; round <= 3; round++) {
    const results = await Promise.all(agents.map((who) => buy(who, last.id)));
    const winners = results.filter((r) => r.ok);
    assert.equal(winners.length, 1, `round ${round}: ${winners.length} checkouts held the last unit`);
    assert.ok(results.filter((r) => !r.ok).every((r) => !r.ok && ["OUT_OF_STOCK"].includes(r.error.code)));
    const winnerIndex = results.findIndex((r) => r.ok);
    const order = await placed(agents[winnerIndex], (winners[0] as { view: { id: string } }).view.id, `race-${round}`);
    assert.ok(order.ok);
    const orders = await db.select().from(orderLine).innerJoin(editionUnit, eq(orderLine.editionUnitId, editionUnit.id))
      .where(and(eq(editionUnit.editionId, last.id), isNull(orderLine.releasedAt)));
    assert.equal(orders.length, 1, "exactly one order names the last unit");
    // back to a fresh last unit for the next round
    const mineNow = await db.select({ id: customerOrder.id }).from(customerOrder).where(eq(customerOrder.accountId, agents[winnerIndex]));
    for (const { id: oid } of mineNow) await db.update(orderLine).set({ releasedAt: new Date() }).where(eq(orderLine.orderId, oid));
    await db.update(customerOrder).set({ status: "cancelled" }).where(inArray(customerOrder.id, mineNow.map((m) => m.id)));
    await db.update(hold).set({ status: "released" }).where(eq(hold.editionId, last.id));
    await db.update(editionUnit).set({ status: "available", holdId: null, heldUntil: null }).where(eq(editionUnit.editionId, last.id));
  }
  ok("10 agents, one unit left, 3 rounds: exactly one checkout holds it and exactly one order names it");

  // ---- part 5: the catalog (needs the seed: npm run db:seed) ----
  process.env.CATALOG = "1";
  const catalog = await getCatalog();
  assert.ok(catalog && catalog.state === "public", "seed the catalog first: npm run db:seed");
  const pad = catalog.editions.find((e) => e.slug === "static-pad")!;
  const closedDrop = { ...(await snapshot()), state: "closed" as const };
  const buyCatalog = async (who: string, ...ids: string[]) =>
    createCheckout(who, "ucp", { items: ids.map((variant_id) => ({ variant_id, quantity: 1 })), region: "HCM" }, closedDrop, await getCatalog());
  const [dee, eve] = [await make("dee"), await make("eve")];

  const c = await buyCatalog(dee, pad.id);
  assert.ok(c.ok, "a catalog item is bought on a day the drop is closed");
  assert.equal(c.view.lines[0].unit_price, pad.priceVnd);
  ok("a catalog item can be checked out while the drop is closed");

  refused(await buyCatalog(dee, pad.id, ea.id), "INVALID_REQUEST");
  refused(await buy(eve, ea.id, pad.id), "INVALID_REQUEST");
  ok("catalog and drop items in one checkout are refused, from either side");
  await releaseCheckout(dee, c.view.id);

  // the cap is 5: five bought, the sixth refused
  for (let i = 1; i <= 5; i++) {
    const co = await buyCatalog(eve, pad.id);
    assert.ok(co.ok, `purchase ${i} of 5`);
    const order = await placed(eve, co.view.id, `cat-${i}`);
    assert.ok(order.ok);
    assert.equal((await confirmPayment(order.view.payment_url!.split("/").pop()!, order.view.total, "success")).result, "paid");
  }
  refused(await buyCatalog(eve, pad.id), "CAP_REACHED");
  ok("the cap of 5 per person is enforced on a catalog item");

  // restocking: new numbers continue after the last one and the size grows (the script, as an operator would run it)
  const tote = catalog.editions.find((e) => e.slug === "static-tote")!;
  const restock = (args: string[]) => execFileSync(process.execPath, ["--import", "tsx", "scripts/catalog-restock.ts", ...args], { encoding: "utf8", stdio: "pipe" });
  restock(["static-tote", "2"]);
  const [grown] = await db.select({ size: edition.size }).from(edition).where(eq(edition.id, tote.id));
  const numbers = (await db.select({ n: editionUnit.number }).from(editionUnit).where(eq(editionUnit.editionId, tote.id))).map((r) => r.n);
  assert.equal(grown.size, tote.size + 2);
  assert.equal(Math.max(...numbers), tote.size + 2);
  assert.equal(new Set(numbers).size, numbers.length);
  assert.throws(() => restock(["static-one", "2"]), /No catalog item/); // a drop's item can't be restocked
  // put the seed's size back
  await db.delete(editionUnit).where(and(eq(editionUnit.editionId, tote.id), sql`${editionUnit.number} > ${tote.size}`));
  await db.update(edition).set({ size: tote.size }).where(eq(edition.id, tote.id));
  // the audit row stays: audit_log is append-only, which is what it is for
  ok("restock adds numbers after the last one and grows the size; a drop's item is refused");

  await cleanUp();
  console.log("check:shop-orders (parts 1 to 5) passed");
}

main().then(() => process.exit(0), async (error) => {
  console.error(error);
  await cleanUp().catch(() => {});
  process.exit(1);
});

// Proves UCP checkouts against a real Postgres: all or nothing, a lapsed hold frees its unit, website and UCP holds stay
// apart, and nobody reaches another account's checkout. Later slices add the order and cancel parts here.
// Run: npm run check:shop-orders
// Makes its own drop (number 900_997, never the current one) and test accounts, and removes them after.
import assert from "node:assert/strict";
import { and, eq, inArray, like } from "drizzle-orm";
import { db } from "../src/db";
import { account, address, dropRun, edition, editionUnit, hold, shopCheckout, tier, variant } from "../src/db/schema";
import { getDrop } from "../src/lib/catalogue";
import { activeHolds, holdUnit, releaseHold } from "../src/lib/holds";
import { createCheckout, releaseCheckout, renewCheckout } from "../src/lib/shop-checkout";

const TEST_DROP = 900_997;
const MAIL = "@shoporders.statix.test";
const hour = 3_600_000;

async function cleanUp() {
  const [drop] = await db.select().from(dropRun).where(eq(dropRun.number, TEST_DROP));
  const people = (await db.select({ id: account.id }).from(account).where(like(account.email, `%${MAIL}`))).map((a) => a.id);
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
  const [ea] = await db.insert(edition).values({ dropId: drop.id, variantId: va.id, size: 3, priceVnd: 1000, perPersonCap: 1 }).returning();
  const [eb] = await db.insert(edition).values({ dropId: drop.id, variantId: vb.id, size: 2, priceVnd: 2000, perPersonCap: 1 }).returning();
  for (const e of [ea, eb]) await db.insert(editionUnit).values(Array.from({ length: e.size }, (_, i) => ({ editionId: e.id, number: i + 1 })));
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

  await cleanUp();
  console.log("check:shop-orders (part 1) passed");
}

main().then(() => process.exit(0), async (error) => {
  console.error(error);
  await cleanUp().catch(() => {});
  process.exit(1);
});

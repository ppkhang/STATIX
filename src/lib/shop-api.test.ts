import assert from "node:assert/strict";
import { test } from "node:test";
import type { DropSnapshot } from "./catalogue";
import { quote, searchProducts, shopProducts } from "./shop-api";

const drop = (state: DropSnapshot["state"]): DropSnapshot => ({
  number: 1, name: "Drop 001", state, serverNow: "2026-12-01T00:00:00Z",
  earlyAccessAt: null, publicAt: "2026-12-20T13:00:00Z", nextAt: null,
  editions: [
    { id: "e1", slug: "static-one", name: "Static One", colour: "Clear", size: 500, left: 3, priceVnd: 5_190_000 },
    { id: "e2", slug: "static-one", name: "Static One", colour: "Smoke", size: 500, left: 0, priceVnd: 5_290_000 },
    { id: "e3", slug: "wire", name: "Static Wire", colour: "Black", size: 500, left: 500, priceVnd: 910_000 },
  ],
});

test("editions group into products, with the edition id as the variant id", () => {
  const [one, wire] = shopProducts(drop("public"));
  assert.equal(one.id, "static-one");
  assert.deepEqual(one.variants, [
    { id: "e1", name: "Clear", price: 5_190_000, available: 3, in_stock: true },
    { id: "e2", name: "Smoke", price: 5_290_000, available: 0, in_stock: false },
  ]);
  assert.equal(wire.id, "wire");
});

test("a closed drop has nothing available, and the description says where the drop stands", () => {
  assert.ok(shopProducts(drop("closed")).every((p) => p.variants.every((v) => v.available === 0 && !v.in_stock)));
  const [one] = shopProducts(drop("scheduled"));
  assert.match(one.description, /Drop 001: not open yet\. Public opening 20\/12\/2026, 20:00 \(Vietnam time\)/);
});

test("no drop means no products", () => assert.deepEqual(shopProducts(null), []));

test("search needs every word, and an empty search lists everything", () => {
  const all = shopProducts(drop("public"));
  assert.deepEqual(searchProducts(all, "desk speaker").map((p) => p.id), ["static-one"]);
  assert.equal(searchProducts(all, "  ").length, 2);
  assert.equal(searchProducts(all, "speaker cable").length, 0);
});

test("nothing is available before the opening", () => {
  assert.ok(shopProducts(drop("scheduled")).every((p) => p.variants.every((v) => v.available === 0)));
  assert.equal(shopProducts(drop("early_access"))[0].variants[0].available, 3);
});

const priced = (...args: Parameters<typeof quote>) => quote(...args) as Exclude<ReturnType<typeof quote>, { error: unknown }>;

test("a quote adds the shipping fee for the place, and says whether it is in stock", () => {
  const all = shopProducts(drop("public"));
  const q = priced(all, { items: [{ variant_id: "e1", quantity: 1 }], region: "HN" });
  assert.deepEqual([q.subtotal, q.shipping_fee, q.total, q.in_stock], [5_190_000, 40_000, 5_230_000, true]);
  assert.equal(priced(all, { items: [{ variant_id: "e2", quantity: 1 }], region: "HCM" }).in_stock, false);
  assert.equal(priced(shopProducts(drop("scheduled")), { items: [{ variant_id: "e1", quantity: 1 }], region: "HCM" }).in_stock, false);
});

test("a quote refuses bad baskets", () => {
  const all = shopProducts(drop("public"));
  const code = (body: object) => (quote(all, body) as { error: { code: string } }).error.code;
  assert.equal(code({ items: [], region: "HCM" }), "INVALID_REQUEST");
  assert.equal(code({ items: [{ variant_id: "e1", quantity: 2 }], region: "HCM" }), "INVALID_REQUEST");
  assert.equal(code({ items: [{ variant_id: "e1", quantity: 1 }, { variant_id: "e2", quantity: 1 }], region: "HCM" }), "INVALID_REQUEST");
  assert.equal(code({ items: [{ variant_id: "e1", quantity: 1 }], region: "HCM", promo_code: "X" }), "INVALID_REQUEST");
  assert.equal(code({ items: [{ variant_id: "nope", quantity: 1 }], region: "HCM" }), "NOT_FOUND");
});

test("each refused hold has its own code for UCP", async () => {
  const { holdError } = await import("./shop-api");
  const codes = Object.fromEntries(["soldOut", "cap", "notOpen", "closed", "needEmail", "needPhone", "needInvite", "unknown"].map((e) => [e, holdError(e).code]));
  assert.deepEqual(codes, {
    soldOut: "OUT_OF_STOCK", cap: "CAP_REACHED", notOpen: "NOT_OPEN", closed: "NOT_OPEN",
    needEmail: "NOT_ELIGIBLE", needPhone: "NOT_ELIGIBLE", needInvite: "NOT_ELIGIBLE", unknown: "NOT_FOUND",
  });
  assert.equal(holdError("something new").code, "NOT_FOUND");
});

test("a checkout reads open while a hold runs, expired once none does", async () => {
  const { checkoutView } = await import("./shop-api");
  const soon = new Date(Date.now() + 60_000), later = new Date(Date.now() + 120_000);
  const line = (live: boolean, expiresAt: Date) => ({ editionId: "e1", colour: "Clear", priceVnd: 5_000_000, number: 7, expiresAt, live });
  const co = { id: "c1", status: "open", region: "HCM" };
  const open = checkoutView(co, [line(true, later), line(true, soon)]);
  assert.equal(open.status, "open");
  assert.equal(open.hold.expires_at, soon.toISOString());
  assert.equal(open.total, open.subtotal + open.shipping_fee);
  assert.equal(checkoutView(co, [line(false, soon)]).status, "expired");
  assert.equal(checkoutView({ ...co, status: "released" }, [line(false, soon)]).status, "released");
});

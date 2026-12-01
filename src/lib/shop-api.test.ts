import assert from "node:assert/strict";
import { test } from "node:test";
import type { DropSnapshot } from "./catalogue";
import { searchProducts, shopProducts } from "./shop-api";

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

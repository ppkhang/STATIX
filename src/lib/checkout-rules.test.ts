// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanAddress, cleanPin, shippingEstimateVnd } from "./checkout-rules";
import { inList, PROVINCES } from "./vn-places";

test("shipping estimate reads the province however it's typed", () => {
  for (const name of ["Hồ Chí Minh", "TP HCM", "ho chi minh city", "Sài Gòn"]) assert.equal(shippingEstimateVnd(name), 30_000, name);
  for (const name of ["Hà Nội", "hanoi"]) assert.equal(shippingEstimateVnd(name), 40_000, name);
  for (const name of ["Đà Nẵng", "Cần Thơ", ""]) assert.equal(shippingEstimateVnd(name), 50_000, name);
});

test("an address needs every field and a Vietnamese mobile", () => {
  const good = { recipient: " Ada  Nguyen ", receiverPhone: "0912 345 678", province: "Hà Nội", ward: "Ward 1", street: "1 Test Street" };
  assert.deepEqual(cleanAddress(good), { value: { ...good, recipient: "Ada Nguyen", receiverPhone: "+84912345678" } });
  assert.deepEqual(cleanAddress({ ...good, street: "  " }), { problem: "missing" });
  assert.deepEqual(cleanAddress({ ...good, receiverPhone: "123" }), { problem: "badPhone" });
  assert.deepEqual(cleanAddress({ ...good, ward: "x".repeat(121) }), { problem: "tooLong" });
});

test("the pin is optional and must sit in Vietnam", () => {
  assert.deepEqual(cleanPin("10.7769", "106.7009"), { lat: 10.7769, lng: 106.7009 });
  for (const [lat, lng] of [["", ""], ["10.7", ""], ["abc", "106"], ["51.5", "-0.12"], ["NaN", "106"]]) assert.equal(cleanPin(lat, lng), null, `${lat},${lng}`);
});

test("the place list carries the full names the shipping table reads", () => {
  assert.equal(PROVINCES.length, 34);
  const [hcm, wardsOfHcm] = PROVINCES.find(([name]) => name === "Thành phố Hồ Chí Minh")!;
  assert.equal(shippingEstimateVnd(hcm), 30_000);
  assert.ok(inList(hcm, wardsOfHcm[0]));
  assert.equal(inList("Thành phố Hà Nội", wardsOfHcm[0]), false);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { eventBody, signEvent } from "./ucp-events";
import { ucpOrderStatus, ucpPaymentStatus } from "./shop-api";

test("the signature is the one UCP checks: sha256= HMAC of timestamp.body (vector made with Python's hmac)", () => {
  assert.equal(signEvent("whsec", "1700000000", '{"a":1}'), "sha256=8ad37ba156048ae0e0a5533c75cdf26fee88b07f93cb57ee4c80adb053012032");
});

test("an event body carries the order number and UCP's status", () => {
  const event = JSON.parse(eventBody("order.paid", "ST-ABC", "paid", {}, new Date("2026-12-03T10:00:00Z")));
  assert.deepEqual(event.data, { order_id: "ST-ABC", status: "placed" });
  assert.equal(event.type, "order.paid");
  assert.match(event.id, /^evt_[0-9a-f]{16}$/);
  assert.equal(JSON.parse(eventBody("order.cancelled", "ST-ABC", "refunded", { refund_ref: "r1" })).data.refund_ref, "r1");
});

test("every STATIX order status has a UCP status", () => {
  const all = { pending: "pending_payment", paid: "placed", confirmed: "placed", packing: "processing", shipped: "shipped", delivered: "delivered", completed: "delivered", cancelled: "cancelled", refunded: "cancelled" };
  for (const [from, to] of Object.entries(all)) assert.equal(ucpOrderStatus(from), to);
});

test("payment status: created reads as pending, a cancelled try as failed", () => {
  assert.deepEqual(["created", "pending", "succeeded", "failed", "cancelled", undefined].map(ucpPaymentStatus), ["pending", "pending", "succeeded", "failed", "failed", "pending"]);
});

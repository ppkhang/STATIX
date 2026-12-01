// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanInterests, cleanSource, onJoin, csv, waitlistFilter } from "./waitlist-rules";

test("one entry per address: what a repeat signup does", () => {
  assert.equal(onJoin(undefined), "create");
  assert.equal(onJoin("left"), "restart");
  assert.equal(onJoin("pending"), "relink");
  for (const status of ["confirmed", "invited"]) assert.equal(onJoin(status), "already");
});

test("only campaign tags are kept as the source", () => {
  assert.deepEqual(cleanSource({ utm_source: " ig ", utm_medium: "story", email: "a@b.com", fbclid: "x" }), { utm_source: "ig", utm_medium: "story" });
  assert.equal(cleanSource({ utm_source: "x".repeat(500) })!.utm_source.length, 100);
  for (const nothing of [null, "utm_source=ig", {}, { utm_source: 7 }, { utm_source: "  " }]) assert.equal(cleanSource(nothing), null);
});

test("interests are limited to real products, once each", () => {
  assert.deepEqual(cleanInterests(["wire", "wire", "nope", "signal"], ["static-one", "signal", "stand", "wire"]), ["signal", "wire"]);
});

test("CSV cells are quoted, and none can run as a formula", () => {
  assert.equal(csv([["a", "b\"c", "d,e"]]), '"a","b""c","d,e"\r\n');
  for (const bad of ["=1+1", "+1", "-1", "@SUM(A1)", "\t=1", "\r=1"]) assert.equal(csv([[bad]]), `"'${bad}"\r\n`);
});

test("waitlist filters take only what looks right, and \"to\" includes the whole day", () => {
  const read = (values: Record<string, string>) => waitlistFilter((name) => values[name] ?? "");
  assert.deepEqual(read({ drop: "0", product: "a b", from: "yesterday", to: "2026-13-40" }), { drop: undefined, product: undefined, from: undefined, before: undefined });
  const good = read({ drop: "1", product: "static-one", from: "2026-12-01", to: "2026-12-01" });
  assert.deepEqual([good.drop, good.product, good.from!.toISOString(), good.before!.toISOString()], [1, "static-one", "2026-11-30T17:00:00.000Z", "2026-12-01T17:00:00.000Z"]);
});

// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { currentDrop, dropStatus, editionState } from "./drop-status";

const at = (time: string) => new Date(`2026-12-20T${time}:00+07:00`);
const drop = { state: "scheduled", earlyAccessAt: at("19:30"), publicAt: at("20:00"), closeAt: at("23:00") };

test("state follows the server clock", () => {
  assert.deepEqual(dropStatus(drop, at("19:29"), 5), { state: "scheduled", nextAt: drop.earlyAccessAt });
  assert.deepEqual(dropStatus(drop, at("19:30"), 5), { state: "early_access", nextAt: drop.publicAt });
  assert.deepEqual(dropStatus(drop, at("20:00"), 5), { state: "public", nextAt: drop.closeAt });
  assert.deepEqual(dropStatus(drop, at("23:00"), 5), { state: "closed", nextAt: null });
});

test("sold out only once selling has started", () => {
  assert.equal(dropStatus(drop, at("19:00"), 0)?.state, "scheduled");
  assert.equal(dropStatus(drop, at("19:45"), 0)?.state, "sold_out");
  assert.equal(dropStatus(drop, at("21:00"), 0)?.state, "sold_out");
  assert.equal(editionState("public", 0), "sold_out");
  assert.equal(editionState("scheduled", 0), "scheduled");
  assert.equal(editionState("public", 3), "public");
});

test("no early-access window goes straight to public", () => {
  const plain = { ...drop, earlyAccessAt: null };
  assert.deepEqual(dropStatus(plain, at("19:45"), 5), { state: "scheduled", nextAt: drop.publicAt });
  assert.equal(dropStatus(plain, at("20:00"), 5)?.state, "public");
});

test("the current drop is the earliest one still open", () => {
  const one = { ...drop, number: 1 };
  const two = { ...drop, number: 2 };
  const pick = (drops: (Omit<typeof one, "closeAt"> & { closeAt: Date | null })[], time = "19:45") => currentDrop(drops, at(time))?.number;
  assert.equal(pick([two, one]), 1);
  assert.equal(pick([{ ...one, state: "closed" }, two]), 2);
  assert.equal(pick([one, { ...two, closeAt: null }], "23:30"), 2, "past its closing time");
  assert.equal(pick([{ ...one, state: "closed" }, { ...two, state: "closed" }]), 2, "all closed: the newest");
  assert.equal(pick([{ ...one, state: "draft" }, two]), 2);
  assert.equal(pick([{ ...one, state: "draft" }]), undefined);
});

test("the catalog is never the current drop, and is public at any time", () => {
  const catalog = { state: "public", kind: "catalog", number: 0, earlyAccessAt: null, publicAt: new Date("2026-01-01"), closeAt: null };
  const one = { ...drop, number: 1 };
  assert.equal(currentDrop([catalog, one], at("19:45"))?.number, 1);
  assert.equal(currentDrop([catalog], at("19:45")), undefined);
  for (const time of ["00:00", "19:45", "23:59"]) assert.equal(dropStatus(catalog, at(time), 5)?.state, "public");
  assert.equal(dropStatus(catalog, at("21:00"), 0)?.state, "sold_out");
});

test("the column can hide or close a drop", () => {
  assert.equal(dropStatus({ ...drop, state: "draft" }, at("21:00"), 5), null);
  assert.equal(dropStatus({ ...drop, state: "closed" }, at("19:00"), 5)?.state, "closed");
});

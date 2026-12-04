// Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";
import { catalogOn } from "./catalog-rules";

test("the catalog is off unless CATALOG=1", () => {
  assert.equal(catalogOn({}), false);
  assert.equal(catalogOn({ CATALOG: "" }), false);
  assert.equal(catalogOn({ CATALOG: "true" }), false);
  assert.equal(catalogOn({ CATALOG: "1" }), true);
});

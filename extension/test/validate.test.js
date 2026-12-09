import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPrice } from "../lib/validate.js";

test("normal price has no flags", () => assert.deepEqual(checkPrice(5.99, 0.6, [0.55, 0.62, 0.65]), []));
test("no history is not flagged", () => assert.deepEqual(checkPrice(5.99, 0.6, []), []));
test("too little history is not compared", () => assert.deepEqual(checkPrice(59.9, 5.99, [0.6, 0.61]), []));

test("far above median is flagged", () => {
  const flags = checkPrice(59.9, 5.99, [0.6, 0.61, 0.59, 0.62]); // misread $5.99
  assert.equal(flags.length, 1);
  assert.match(flags[0], /far from median/);
});

test("far below median is flagged", () => assert.match(checkPrice(0.59, 0.059, [0.6, 0.61, 0.59]).join(), /far from median/));
test("within 2x of median is ok", () => assert.deepEqual(checkPrice(9.99, 1.0, [0.55, 0.6, 0.65]), []));

test("bad prices are flagged", () => {
  assert.ok(checkPrice(0, null, []).includes("non-positive price"));
  assert.match(checkPrice(999, 10, []).join(), /too high/);
});

test("an unknown size isn't flagged", () => assert.deepEqual(checkPrice(3.99, null, [3, 3, 3]), []));

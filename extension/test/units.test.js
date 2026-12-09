import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSize, unitPrice } from "../lib/units.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);

const cases = [
  ["500 g", 500, "g"], ["1 kg", 1000, "g"], ["1.5kg", 1500, "g"], ["1,5 kg", 1500, "g"],
  ["750 mL", 750, "ml"], ["4 L", 4000, "ml"], ["2 x 375 g", 750, "g"], ["12 × 355 ml", 4260, "ml"],
  ["12 un", 12, "each"], ["1 un", 1, "each"], ["/kg", 1000, "g"], ["$4.99/lb", 453.592, "g"],
  ["per lb", 453.592, "g"], ["Peanut butter, 1\u00a0kg", 1000, "g"], ["10 un, 210 g", 210, "g"],
  ["4x58 g", 232, "g"], ["1 bunch", 1, "each"], ["5 pieces", 5, "each"], ["Sold individually", 1, "each"],
];

for (const [text, amount, base] of cases) {
  test(`parseSize(${JSON.stringify(text)})`, () => {
    const q = parseSize(text);
    assert.ok(q);
    assert.equal(q.base, base);
    close(q.amount, amount, 1e-3);
  });
}

for (const text of [null, "", "family size", "3 to 4 per tray", "bunches of fun"]) {
  test(`parseSize(${JSON.stringify(text)}) is unknown`, () => assert.equal(parseSize(text), null));
}

test("unit price per 100 g", () => {
  const up = unitPrice(5.99, parseSize("1 kg"));
  assert.ok(up);
  assert.equal(up.label, "/100g");
  close(up.value, 0.599);
});

/** The unit price of `price` for `size`, which the test expects to be known. */
function per(price, size) {
  const up = unitPrice(price, parseSize(size));
  assert.ok(up, `no unit price for ${size}`);
  return up;
}

test("multipack can beat sticker price", () => {
  assert.ok(per(7.99, "2 x 750 g").value < per(3.49, "500 g").value);
});

test("per weight, per ml, per item", () => {
  close(per(4.99, "/lb").value, 1.1001, 1e-3);
  assert.equal(per(5.49, "4 L").label, "/100ml");
  assert.deepEqual(unitPrice(6, parseSize("12 un")), { value: 0.5, label: "/ea" });
});

test("unknown unit price", () => {
  assert.equal(unitPrice(5, parseSize(null)), null);
  assert.equal(unitPrice(0, parseSize("1 kg")), null);
  assert.equal(unitPrice(5, parseSize("0 g")), null);
});

test("sheets, metres and more counts", () => {
  assert.deepEqual(parseSize("12x242 sheets"), { amount: 2904, base: "sheet" });
  assert.deepEqual(unitPrice(14.52, parseSize("12x242 sheets")), { value: 0.5, label: "/100sheets" });
  assert.deepEqual(unitPrice(4.5, parseSize("30 m")), { value: 0.15, label: "/m" });
  assert.deepEqual(unitPrice(10, parseSize("20 pc")), { value: 0.5, label: "/ea" });
  assert.deepEqual(parseSize("24 tab"), { amount: 24, base: "each" });
  assert.deepEqual(parseSize("473 mL - can"), { amount: 473, base: "ml" }); // "m" must not steal "mL"
  assert.deepEqual(parseSize("2 Medium"), null);
});

test("doses are priced per tablet", () => {
  assert.deepEqual(parseSize("60 x 10 mg"), { amount: 60, base: "each" });
  assert.deepEqual(parseSize("200 un x 1,000 mg - softgels"), { amount: 200, base: "each" });
  assert.deepEqual(parseSize("45 un x 10 mg - gummies"), { amount: 45, base: "each" });
  assert.deepEqual(parseSize("90 tablets, 500 mg"), { amount: 90, base: "each" });
  assert.equal(parseSize("500 mg"), null);
});

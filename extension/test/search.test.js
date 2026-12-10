// Search ranking over the real product names in catalog-names.json (refresh with
// `node scripts/export-names.mjs`). The cases are in search-cases.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { headStats, isBestMatch, search } from "../lib/catalog.js";
import { CASES } from "./search-cases.js";

const byStore = JSON.parse(readFileSync(new URL("./catalog-names.json", import.meta.url), "utf8"));
const rows = /** @type {any[]} */ (Object.entries(byStore).flatMap(([store, names]) => names.map((name) => ({ store, name }))));
const stats = headStats(rows);

for (const { q, best, rest } of CASES) {
  test(`search "${q}": the thing first, mentions after`, () => {
    const found = /** @type {any[]} */ (search(rows, q));
    for (const name of [...best, ...rest]) {
      const row = found.find((r) => r.name === name);
      assert.ok(row, `"${name}" isn't a match for "${q}" (or isn't in catalog-names.json)`);
      assert.equal(isBestMatch(row, q, stats), best.includes(name), `"${name}" should ${best.includes(name) ? "" : "not "}be a best match for "${q}"`);
    }
  });
}

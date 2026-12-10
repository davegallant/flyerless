// Prints how searches split into best matches and the rest, over the real product names in
// extension/test/catalog-names.json. Run it before and after changing the ranking in
// lib/catalog.js and compare. Queries default to every search in test/search-cases.js.
//   node scripts/search-eval.mjs [--all] [query...]   (--all lists every row, not the first 15)
import { readFileSync } from "node:fs";
import { headStats, isBestMatch, search } from "../extension/lib/catalog.js";
import { CASES, KNOWN_MISSES } from "../extension/test/search-cases.js";

const args = process.argv.slice(2);
const all = args.includes("--all");
const queries = args.filter((a) => a !== "--all");
const byStore = JSON.parse(readFileSync(new URL("../extension/test/catalog-names.json", import.meta.url), "utf8"));
const rows = Object.entries(byStore).flatMap(([store, names]) => names.map((name) => ({ store, name })));
const stats = headStats(rows);
const limit = all ? Infinity : 15;

for (const q of queries.length ? queries : CASES.map((c) => c.q)) {
  const found = /** @type {any[]} */ (search(/** @type {any} */ (rows), q));
  const best = found.filter((r) => isBestMatch(r, q, stats));
  const rest = found.filter((r) => !best.includes(r));
  console.log(`\n## ${q}: ${best.length} best, ${rest.length} more`);
  for (const r of best.slice(0, limit)) console.log(`  + ${r.name}  [${r.store}]`);
  if (best.length > limit) console.log(`  + … ${best.length - limit} more`);
  for (const r of rest.slice(0, limit)) console.log(`  - ${r.name}  [${r.store}]`);
  if (rest.length > limit) console.log(`  - … ${rest.length - limit} more`);
}

if (!queries.length) {
  console.log("\n## known misses (search-cases.js)");
  for (const m of KNOWN_MISSES) {
    const row = /** @type {any[]} */ (search(/** @type {any} */ (rows), m.q)).find((r) => r.name === m.name);
    const now = row && isBestMatch(row, m.q, stats) ? "best" : "rest";
    console.log(`  ${now === m.want ? "FIXED " : "      "}${m.q}: "${m.name}" is ${now}, want ${m.want} (${m.why})`);
  }
}

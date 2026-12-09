// Rebuild data/farmboy-stores.json: each Farm Boy store's name (as the weekly specials list
// names it) and the first three characters of its postal code, so the nearest store can be
// found locally from the postal area table. Farm Boy publishes no coordinates; each store's
// page has its address. The site's robots.txt asks for 10 s between requests, so this takes
// about 10 minutes. Run when stores open or close:
//   node extension/scripts/farmboy-stores.mjs

import { writeFileSync } from "node:fs";

const SITE = "https://www.farmboy.ca";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = async (url) => {
  const res = await fetch(url, { headers: { "User-Agent": "flyers (personal grocery flyer reader)" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res;
};
const decode = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, "&");

const stores = await (await get(`${SITE}/wp-json/wp/v2/stores?per_page=100&_fields=title,link`)).json();
const out = {};
for (const s of stores) {
  await sleep(10_000);
  const name = decode(s.title.rendered).trim();
  const html = await (await get(s.link)).text();
  // the first real-looking postal code ("N5X 3W1"); letters D F I O Q U never appear in one
  const postal = html.match(/\b([ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]) \d[ABCEGHJ-NPRSTV-Z]\d\b/)?.[1];
  console.log(name, postal ?? "(no postal code)");
  if (postal) out[name] = postal;
}
const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(new URL("../data/farmboy-stores.json", import.meta.url), JSON.stringify(sorted, null, 1) + "\n");
console.log(`${Object.keys(sorted).length} of ${stores.length} stores`);

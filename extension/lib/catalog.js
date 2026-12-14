// Pure data logic shared by the service worker and the app page: enrich items into rows
// with unit prices and flags, then search and rank them. No browser APIs here, so it's
// testable with `node --test`.

import { parseSize, unitPrice } from "./units.js";
import { lastFlyerStart } from "./schedule.js";
import { checkPrice } from "./validate.js";

const HISTORY_LIMIT = 12; // flyer weeks of prices kept per item
const HISTORY_WEEKS = 12; // items not seen for this long are forgotten

export const itemKey = (item) => `${item.brand ?? ""} ${item.name} ${item.size ?? ""}`.toLowerCase().split(/\s+/).filter(Boolean).join(" ");

/** Turn one store's raw items into rows. `history` is that store's: item key -> { w, p },
 *  unit prices `p` from earlier flyer weeks, the last one for week `w` (a day number, see
 *  `flyerWeek`). It's updated in place, one price per item per week, so fetching again in
 *  the same week replaces that week's price rather than adding another. */
export function buildRows(store, items, history, week = 0) {
  return items.map((item) => {
    const key = itemKey(item);
    const up = unitPrice(item.price, parseSize(item.size));
    const entry = history[key];
    const past = !entry ? [] : entry.w === week ? entry.p.slice(0, -1) : entry.p;
    const flags = checkPrice(item.price, up?.value ?? null, past);
    if (up) history[key] = { w: week, p: [...past, up.value].slice(-HISTORY_LIMIT) };
    const pctOff = item.regularPrice > item.price ? (100 * (item.regularPrice - item.price)) / item.regularPrice : null;
    return { ...item, store, unitPrice: up?.value ?? null, unitLabel: up?.label ?? null, pctOff, flags };
  });
}

/** Days since 1970 of the flyer week's start (its local date, so DST can't shift it): a
 *  compact week id. */
export const flyerWeek = (start) => Date.UTC(start.getFullYear(), start.getMonth(), start.getDate()) / 864e5;

/** Drop items last priced more than HISTORY_WEEKS before `week`. */
export function pruneHistory(history, week) {
  for (const [key, { w }] of Object.entries(history)) if (week - w > HISTORY_WEEKS * 7) delete history[key];
  return history;
}

/** How many items had a price in the flyer week before `week`. */
export const lastWeekCount = (history, week) => Object.values(history).filter((e) => e.w === week - 7).length;

// A store's API can answer with a near-empty flyer for a while after the weekly switch (PC
// Express did on 2026-12-10: No Frills 1 item where the week before had 1,389, Superstore 855
// of 2,202). A flyer under half of last week's, in the first two days of the week, is taken as
// not out yet. So is an empty flyer then, with or without history (a store added this week).
// Later in the week, what comes is kept: a store can have a smaller flyer.
const NOT_OUT_SHARE = 0.5;
const NOT_OUT_MIN_LAST_WEEK = 50; // smaller flyers vary too much to judge
const NOT_OUT_DAYS = 2;

/** Whether it's early enough in the flyer week for flyerNotOut to judge. */
export const flyerJustSwitched = (now = new Date()) => now.getTime() - lastFlyerStart(now).getTime() <= NOT_OUT_DAYS * 864e5;

/** How many different items have a unit price: what the price history counts. */
export const pricedCount = (items) =>
  new Set(items.filter((i) => unitPrice(i.price, parseSize(i.size))).map(itemKey)).size;

/** Whether `count` items, against the store's `history`, look like a flyer not published yet.
 *  `priced` is how many of them have a unit price (pricedCount), since only those are in the
 *  history it's compared with. */
export function flyerNotOut(count, history, week, { now = new Date(), priced = count } = {}) {
  if (!flyerJustSwitched(now)) return false;
  if (count === 0) return true;
  const last = lastWeekCount(history, week);
  return last >= NOT_OUT_MIN_LAST_WEEK && priced < last * NOT_OUT_SHARE;
}

const LABEL_ORDER = { "/100g": 0, "/100ml": 1, "/ea": 2, "/100sheets": 3, "/m": 4 };

/** Unit price within each unit (per 100 g, per 100 mL, per item); unknown sizes last. */
export const byUnitPrice = (a, b) =>
  (LABEL_ORDER[a.unitLabel] ?? 9) - (LABEL_ORDER[b.unitLabel] ?? 9) ||
  (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity) ||
  a.price - b.price;

// Lowercase, without accents ("Crème" -> "creme"), punctuation as spaces.
const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%.]+/g, " ").trim();

// Singular: "bananas" -> "banana", "berries" -> "berry", "tomatoes" -> "tomato".
const stem = (w) =>
  w.length > 4 && w.endsWith("ies") ? `${w.slice(0, -3)}y`
  : w.length > 4 && /(oes|ches|shes|sses|xes)$/.test(w) ? w.slice(0, -2)
  : w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1)
  : w;

// A word and its singular, so "apples" finds "Apple".
const forms = (word) => [...new Set([word, stem(word)])];

// Each row's searchable text, folded once rather than on every keystroke, with a leading
// space so words match from their start ("apple" finds "applesauce", not "pineapple").
const hayCache = new WeakMap();
const hay = (r) => {
  let h = hayCache.get(r);
  if (h === undefined) hayCache.set(r, (h = ` ${fold(`${r.brand ?? ""} ${r.name}`)}`));
  return h;
};

// What a search word also finds: names that spell a brand out ("Coca-Cola Soda" for "coke";
// most stores write Coca-Cola, and No Frills' flyer only that).
const ALSO = { coke: ["coca cola"] };

/** Every word (or its singular, or what ALSO lists for it) must start a word in brand + name,
 *  accents and case aside. */
export function search(rows, term) {
  const words = fold(term).split(" ").filter(Boolean)
    .map((w) => [...forms(w), ...(ALSO[w] ?? [])].map((f) => ` ${f}`));
  if (!words.length) return [];
  return rows
    .filter((r) => {
      const h = hay(r);
      return words.every((alts) => alts.some((w) => h.includes(w)));
    })
    .sort(byUnitPrice);
}

// Packaging and units, not the product: "Gala Apples, 4 lb bag", "Bag of Apples", "1.36 kg".
const PACKAGING = new Set(["bag", "box", "pack", "package", "pkg", "case", "tray", "tub", "bunch", "each", "count",
  "value", "size", "g", "kg", "ml", "l", "lb", "oz", "un", "ea", "ct", "pk", "x"]);

// What follows these describes the product rather than naming it: "Cherry Tomatoes on the
// Vine", "Orange Juice with Pulp", "Sardines in Tomato Sauce".
const AFTER = new Set(["with", "on", "in", "for", "from"]);

// A name's comma-separated parts as stemmed words, without brackets, sizes, numbers or
// packaging, with "Bag of" / "Box of" style openings dropped and cut at AFTER words.
const parts = (name) => name.replace(/\([^)]*\)/g, " ").split(",")
  .map((p) => {
    let words = fold(p).split(" ").filter((w) => w && !/\d/.test(w)).map(stem);
    const of = words.indexOf("of");
    if (of > 0 && of <= 2 && words.slice(0, of).every((w) => PACKAGING.has(w))) words = words.slice(of + 1);
    const cut = words.findIndex((w, i) => i > 0 && AFTER.has(w));
    return (cut > 0 ? words.slice(0, cut) : words).filter((w) => !PACKAGING.has(w));
  })
  .filter((p) => p.length);

/** The product's head noun, stemmed: grocery names end with what the thing is ("Strawberry
 *  Banana Protein Beverage"). Commas either add details after it ("Hawaiian Pizza, Casa Di
 *  Mama") or list toppings before it ("Chicken, Bacon and Onion Pizza"), so with `stats` it's
 *  the last product-like word of whichever part ends in the most product-like one; without,
 *  the first part's last word. */
function headWord(name, stats) {
  if (!stats) return parts(name)[0]?.at(-1) ?? "";
  // a trailing descriptor is skipped ("Ground Beef Lean"); see headStats
  const lasts = parts(name).map((p) => p.findLast((w) => stats.get(w) !== 0) ?? p.at(-1));
  return lasts.reduce((a, b) => ((stats.get(b) ?? 0) > (stats.get(a) ?? 0) ? b : a), lasts[0] ?? "");
}

/** How often each word (stemmed) is a name's head noun, out of the names it appears in:
 *  "yogurt" or "pizza" mostly are, "banana" or "strawberry" (flavours) mostly aren't. Learned
 *  from the catalog itself, so it follows each store's naming: a first pass takes the first
 *  comma part's head, a second picks heads with the first pass's numbers. Cached per array. */
const statsCache = new WeakMap();
export function headStats(rows) {
  let stats = statsCache.get(rows);
  if (stats) return stats;
  const count = (prev) => {
    const counts = new Map();
    for (const r of rows) {
      const head = headWord(r.name, prev);
      for (const w of new Set(parts(r.name).flat())) {
        const c = counts.get(w) ?? { head: 0, all: 0 };
        c.all++;
        if (w === head) c.head++;
        counts.set(w, c);
      }
    }
    // 3+ heads: not chance. A word seen 10+ times that rarely ends a name is a descriptor
    // ("lean"), scored 0; rarer words are left out, as unknown ("nutcrackers").
    return new Map([...counts].filter(([, c]) => c.head >= 3 || c.all >= 10).map(([w, c]) => [w, c.head >= 3 ? c.head / c.all : 0]));
  };
  stats = count(count(undefined));
  statsCache.set(rows, stats);
  return stats;
}

// How much more product-like another word must be to outrank the head: "Pudding Cups Banana"
// (cup 0.36 vs banana 0.16) and "Juice Boxes Apple" (0.46 vs 0.25) aren't banana or apple,
// but "Whole Bean Coffee" (bean 0.57 vs coffee 0.42) stays coffee. Tune with search-eval.
const OUTRANK = 1.5;

/** Whether the row is the thing searched for, not just something that mentions it: the last
 *  search word is the name's head noun, and no other word in the name is clearly more often a
 *  product than it ("Pudding Cups Banana" is cups: "cups" ends names far more often than
 *  "banana" does). `stats` is `headStats(allRows)`. */
export function isBestMatch(row, term, stats) {
  const words = fold(term).split(" ").filter(Boolean).map(stem);
  if (!words.length) return false;
  const head = headWord(row.name, stats);
  if (head !== words.at(-1)) return false;
  const own = stats.get(head) ?? 0;
  return parts(row.name).flat().every((w) => words.includes(w) || (stats.get(w) ?? 0) <= OUTRANK * own);
}

/** Biggest discounts off the regular price, skipping flagged rows. */
export function deals(rows, limit = 100) {
  return rows.filter((r) => r.pctOff && !r.flags.length).sort((a, b) => b.pctOff - a.pctOff).slice(0, limit);
}

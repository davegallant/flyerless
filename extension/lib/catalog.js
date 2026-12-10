// Pure data logic shared by the service worker and the app page: enrich items into rows
// with unit prices and flags, then search and rank them. No browser APIs here, so it's
// testable with `node --test`.

import { parseSize, unitPrice } from "./units.js";
import { checkPrice } from "./validate.js";

const HISTORY_LIMIT = 20; // flyer weeks of prices kept per item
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

/** Days since 1970 of the flyer week's start: a compact week id. */
export const flyerWeek = (start) => Math.round(start.getTime() / 864e5);

/** Drop items last priced more than HISTORY_WEEKS before `week`. */
export function pruneHistory(history, week) {
  for (const [key, { w }] of Object.entries(history)) if (week - w > HISTORY_WEEKS * 7) delete history[key];
  return history;
}

const LABEL_ORDER = { "/100g": 0, "/100ml": 1, "/ea": 2, "/100sheets": 3, "/m": 4 };

/** Unit price within each unit (per 100 g, per 100 mL, per item); unknown sizes last. */
export const byUnitPrice = (a, b) =>
  (LABEL_ORDER[a.unitLabel] ?? 9) - (LABEL_ORDER[b.unitLabel] ?? 9) ||
  (a.unitPrice ?? Infinity) - (b.unitPrice ?? Infinity) ||
  a.price - b.price;

/** Every word must appear in brand + name. Sorted by unit price within each unit; unknown sizes last. */
// Lowercase, without accents ("Crème" -> "creme"), punctuation as spaces.
export const fold = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9%.]+/g, " ").trim();

// A word and its singulars, so "apples" finds "Apple", "tomatoes" "Tomato", "berries" "Berry".
function forms(word) {
  const out = [word];
  if (word.length > 4 && word.endsWith("ies")) out.push(`${word.slice(0, -3)}y`);
  if (word.length > 4 && word.endsWith("es")) out.push(word.slice(0, -2));
  if (word.length > 3 && word.endsWith("s")) out.push(word.slice(0, -1));
  return out;
}

// Each row's searchable text, folded once rather than on every keystroke, with a leading
// space so words match from their start ("apple" finds "applesauce", not "pineapple").
const hayCache = new WeakMap();
const hay = (r) => {
  let h = hayCache.get(r);
  if (h === undefined) hayCache.set(r, (h = ` ${fold(`${r.brand ?? ""} ${r.name}`)}`));
  return h;
};

/** Every word (or its singular) must start a word in brand + name, accents and case aside. */
export function search(rows, term) {
  const words = fold(term).split(" ").filter(Boolean).map((w) => forms(w).map((f) => ` ${f}`));
  if (!words.length) return [];
  return rows
    .filter((r) => {
      const h = hay(r);
      return words.every((alts) => alts.some((w) => h.includes(w)));
    })
    .sort(byUnitPrice);
}

// Words that make the search term an ingredient or flavour rather than the product.
const FLAVOUR = / (flavou?r(ed|s)?|scented|style|infused|inspired)( |$)/;

/** The product's head noun: grocery names end with what the thing is ("Strawberry Banana
 *  Protein Beverage"), before any comma ("Banana Bites, Dark Chocolate"), size ("650 g",
 *  "8 x 56 g") or bracket. */
export function headWord(name) {
  const base = fold(name.split(/[,(]/)[0])
    .replace(/( \d[\d.]*( x \d[\d.]*)? ?(g|kg|ml|l|lb|oz|un|ea|pk|ct|pack|count|%))+$/, "")
    .trim();
  return base.split(" ").at(-1) ?? "";
}

/** Whether the row is the thing searched for, not just something that mentions it: the
 *  last search word (or its singular) is the name's head noun, with no "flavoured". */
export function isBestMatch(row, term) {
  const last = fold(term).split(" ").filter(Boolean).at(-1);
  if (!last) return false;
  const name = ` ${fold(row.name)}`;
  if (FLAVOUR.test(name)) return false;
  const want = new Set(forms(last));
  return forms(headWord(row.name)).some((f) => want.has(f));
}

/** Biggest discounts off the regular price, skipping flagged rows. */
export function deals(rows, limit = 100) {
  return rows.filter((r) => r.pctOff && !r.flags.length).sort((a, b) => b.pctOff - a.pctOff).slice(0, limit);
}

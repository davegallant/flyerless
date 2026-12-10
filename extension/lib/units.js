// Turn a size string like "2 x 375 g" into a quantity in a base unit, then a unit price.
// Base units: "g", "ml", "sheet", "m", "each". Unit prices are per 100 g, per 100 ml, per
// 100 sheets (toilet paper, paper towels), per metre (wraps, foil), or per item.

// unit -> [factor to base unit, base unit]
const UNITS = {
  g: [1, "g"], gr: [1, "g"], kg: [1000, "g"], mg: [0.001, "g"],
  lb: [453.592, "g"], lbs: [453.592, "g"], oz: [28.3495, "g"],
  ml: [1, "ml"], cl: [10, "ml"], l: [1000, "ml"],
  ea: [1, "each"], each: [1, "each"], un: [1, "each"], unit: [1, "each"], units: [1, "each"],
  pk: [1, "each"], pack: [1, "each"], piece: [1, "each"], pieces: [1, "each"], bunch: [1, "each"],
  pc: [1, "each"], pcs: [1, "each"], tab: [1, "each"], tabs: [1, "each"], tablets: [1, "each"],
  bar: [1, "each"], bars: [1, "each"], count: [1, "each"], ct: [1, "each"],
  sheet: [1, "sheet"], sheets: [1, "sheet"],
  m: [1, "m"],
};

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const UNIT = String.raw`(kg|mg|gr|g|lbs|lb|oz|ml|cl|l|each|ea|units|unit|un|pack|pk|pieces|piece|bunch|pcs|pc|tablets|tabs|tab|bars|bar|count|ct|sheets|sheet|m)\b`;
const MULTI = new RegExp(String.raw`${NUM}\s*[x×]\s*${NUM}\s*${UNIT}`);
const SINGLE = new RegExp(String.raw`${NUM}\s*${UNIT}`, "g");
const PER = new RegExp(String.raw`(?:/|\bper\s+)\s*${UNIT}`);

const DOSE = /\d\s*(?:mg|mcg|µg|iu)\b/;

const num = (s) => parseFloat(s.replace(",", "."));

/** Parse "500 g", "1.5kg", "2 x 375 mL", "/lb", "12 un". Returns {amount, base} or null. */
export function parseSize(text) {
  if (!text) return null;
  const t = text.toLowerCase().replace(/\u00a0/g, " ");
  if (t.includes("sold individually")) return { amount: 1, base: "each" };
  // vitamins and medicine: "60 x 10 mg", "200 un x 1,000 mg - softgels" are doses, so price
  // them per tablet, not per 100 g of active ingredient
  if (DOSE.test(t)) {
    const n = t.match(/(\d+)\s*(?:[a-z]+\s*)?[x×]/) ?? t.match(new RegExp(String.raw`(\d+)\s*(?:each|ea|units|unit|un|pcs|pc|tablets|tabs|tab|count|ct)\b`));
    return n ? { amount: +n[1], base: "each" } : null;
  }
  let m = t.match(MULTI);
  if (m) {
    const [factor, base] = UNITS[m[3]];
    return { amount: num(m[1]) * num(m[2]) * factor, base };
  }
  const singles = [...t.matchAll(SINGLE)].map(([, n, u]) => ({ amount: num(n) * UNITS[u][0], base: UNITS[u][1] }));
  if (singles.length) {
    // "10 un, 210 g": prefer weight/volume over a count so it compares per 100 g
    return singles.find((s) => s.base !== "each") ?? singles[0];
  }
  m = t.match(PER); // priced per weight unit, e.g. "$4.99/lb"
  if (m) {
    const [factor, base] = UNITS[m[1]];
    return { amount: factor, base };
  }
  return null;
}

/**
 * A store's size written the usual way: "6x93.0 ml" -> "6 x 93 mL", "1.89 l" -> "1.89 L".
 * With `scale`, 1000 g or mL and up become kg or L and "un" becomes "ea" ("2000 G" -> "2 kg",
 * "1 UN" -> "1 ea"). Anything else passes through.
 * @param {string} size @param {boolean} [scale]
 */
export function formatSize(size, scale = false) {
  const m = size.match(/^(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(g|kg|ml|l|ea|un)$/i);
  if (!m || (!scale && /^un$/i.test(m[3]))) return size;
  const [, pack, num, unit] = m;
  let n = parseFloat(num);
  let u = unit.toLowerCase();
  if (scale && u === "g" && n >= 1000) { n /= 1000; u = "kg"; }
  if (scale && u === "ml" && n >= 1000) { n /= 1000; u = "l"; }
  return `${pack ? `${pack} x ` : ""}${+n.toFixed(3)} ${{ ml: "mL", l: "L", un: "ea" }[u] ?? u}`;
}

/** Returns {value, label} with label "/100g", "/100ml", "/100sheets", "/m" or "/ea", or null. */
export function unitPrice(price, qty) {
  if (!qty || qty.amount <= 0 || !(price > 0)) return null;
  if (qty.base === "each") return { value: price / qty.amount, label: "/ea" };
  if (qty.base === "m") return { value: price / qty.amount, label: "/m" };
  if (qty.base === "sheet") return { value: (price / qty.amount) * 100, label: "/100sheets" };
  return { value: (price / qty.amount) * 100, label: `/100${qty.base}` };
}

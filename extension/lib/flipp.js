// Walmart, Shoppers Drug Mart, Giant Tiger, and the Loblaw banners when PC Express has no flyer for them
// (see fetchApiStore), through Flipp's app API (backflipp.wishabi.com). walmart.ca's
// flyer is a Flipp embed and its own pages answer scripts with a CAPTCHA; shoppersdrugmart.ca
// answers them with 403. The API that the Flipp app uses answers plain requests. It isn't
// documented, so it can change.
//
// - /flyers?postal_code=: the flyers for an area. Only the first three characters of the
//   postal code are sent, with a made-up "0A0" after them; it gives the same flyers.
// - /flyers/<id>: the flyer's items: name and price, but rarely a size.
// - /items/<id>: one item: the description holds the size ("Each. 454 g. #30303114."), and
//   dollars_off gives the regular price. One request per item, so they're cached by id
//   (ids are new each week).
//
// The flyers also sell toys, electronics, clothes and beauty products, with nothing marking
// them, so only items with a weight, volume or sheet count are kept: those are groceries and
// household goods, and the ones a unit price helps with.
//
// Shoppers puts weekend-only deals in its flyer as items of their own, with their own
// valid_from and valid_to, and multi-buys as pre_price_text "2/" before the total
// (current_price "7.0", price_text "or 3.99 each, SATURDAY ... ONLY!").

import { parseSize } from "./units.js";

export const FLIPP_API = "https://backflipp.wishabi.com/flipp";
export const FLIPP_AT_ONCE = 4; // item requests in flight
export const FLIPP_DELAY_MS = 500; // pause between batches

/** The flyers for a postal area ("N6A"). @param {string} fsa */
export const flyersUrl = (fsa) => `${FLIPP_API}/flyers?locale=en&postal_code=${encodeURIComponent(`${fsa}0A0`)}`;
/** @param {number} id */
export const flyerUrl = (id) => `${FLIPP_API}/flyers/${id}?locale=en`;
/** @param {number} id */
export const itemUrl = (id) => `${FLIPP_API}/items/${id}?locale=en`;

/**
 * The merchant's weekly flyer running at `now` (the latest to start, if two overlap), or null.
 * Walmart also lists catalogues ("Toy Shop", "Holiday Gifting"); the weekly one is "Flyer".
 * The Loblaw banners' is "Weekly Flyer - Valid Thursday, December 10 - Wednesday, December 16".
 * @param {any[]} flyers @param {string} merchant @param {Date} [now]
 * @returns {{ id: number, validTo: string } | null}
 */
export function pickFlyer(flyers, merchant, now = new Date()) {
  const t = now.getTime();
  const running = flyers
    .filter((f) => f.merchant === merchant && /^(?:weekly )?flyer\b/i.test(f.name))
    .filter((f) => Date.parse(f.valid_from) <= t && t <= Date.parse(f.valid_to))
    .sort((a, b) => Date.parse(b.valid_from) - Date.parse(a.valid_from));
  return running[0] ? { id: running[0].id, validTo: running[0].valid_to } : null;
}

/** Items once each: a flyer can show the same product on two pages, under two ids.
 *  @param {import("./types.js").Item[]} items */
export function uniqueItems(items) {
  const seen = new Set();
  return items.filter((i) => {
    const key = `${i.name}|${i.size}|${i.price}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** Ids of the flyer's priced products (not banners), once each. @param {any} flyer */
export function flyerItemIds(flyer) {
  const ids = (flyer?.items ?? [])
    .filter((i) => i.display_type === 1 && parseFloat(i.price) > 0)
    .map((i) => /** @type {number} */ (i.id));
  return [...new Set(ids)];
}

const GROCERY_SIZE = /^(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|lb|ml|l|sheets)$/i;
const SIZES = /(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?\s*(?:kg|g|lb|ml|l|sheets)\b(?!\s*per\b)/gi;

/**
 * The size in a description or name: "454 g", "16 x 100 g", "3.85 L", "3 lb" (Giant Tiger's
 * bags of produce). Null when there's none,
 * or when it offers a choice ("400 g or shreds 320 g", "Selected varieties and sizes"), which
 * gives no single unit price.
 * @param {string | null | undefined} text
 */
export function sizeIn(text) {
  if (!text) return null;
  const t = text.replace(/#[\d/\s.]+/g, " ").replace(/\s+/g, " ");
  if (/varieties and sizes|sizes vary/i.test(t)) return null;
  if (/\d\s*-\s*\d+(?:[.,]\d+)?\s*(?:kg|g|lb|ml|l|sheets)\b/i.test(t)) return null; // a range: "24 - 100 sheets"
  if (/\d\s*\/\s*\d+(?:[.,]\d+)?\s*(?:kg|g|lb|ml|l|sheets)\b/i.test(t)) return null; // a choice: "650/900 g"
  const found = [...new Set([...t.matchAll(SIZES)].map((m) => m[0].replace(/\s+/g, " ").toLowerCase()))];
  if (found.length !== 1) return null;
  const m = found[0].match(GROCERY_SIZE);
  if (!m) return null;
  const unit = m[3].toLowerCase() === "l" ? "L" : m[3].toLowerCase() === "ml" ? "mL" : m[3].toLowerCase();
  return `${m[1] ? `${m[1]} x ` : ""}${m[2].replace(",", ".")} ${unit}`;
}

/**
 * The size in an item's name, when it's the whole item's: at the end ("PC Salsa 650ML",
 * "WONDER WHITE or WHOLE WHEAT BREAD 675g"). Shoppers names a deal's products with a size
 * for some of them ("McCAIN SUPERFRIES (650g) or PILSBURY TOASTER STRUDEL (6's)"); a size
 * in parentheses or mid-name ("MAGNAVOX 4L AIR FRYER or ESPRESSO MAKER") is one product's.
 * Sets and kits ("FRAGRANCE SET Contains: ... 100mL") aren't priced by size. Giant Tiger leads
 * with a bag's weight in pounds ("5 lb russet potatoes"); only pounds may lead, since "5G"
 * leads phone names.
 * @param {string} name
 */
export function sizeInName(name) {
  if (/\(\s*[\d.,]+\s*(?:kg|g|ml|l)\s*\)/i.test(name) || /\b(?:set|kit)\b/i.test(name)) return null;
  const size = sizeIn(name);
  if (!size) return null;
  const end = name.replace(/[.\s]+$/, "").match(/(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?\s*(?:kg|g|lb|ml|l|sheets)$/i);
  const lead = name.match(/^\d+(?:[.,]\d+)?\s*lb\b/i);
  return [end, lead].some((m) => m && sizeIn(m[0]) === size) ? size : null;
}

/**
 * An item from its /items/<id> answer, or null when it has no grocery size.
 * @param {any} item @returns {import("./types.js").Item | null}
 */
export function parseFlippItem(item) {
  const name = item?.name?.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  const total = parseFloat(item?.current_price);
  if (!name || !(total > 0)) return null;
  // the Loblaw banners' meat and produce: $4.44 "lb", often with "9.79/kg" in the description
  if (/^\s*lb\s*$/i.test(item.price_text ?? "")) return byWeight(item, name, total);
  // "Selected Types & Sizes": the name's size is one of several
  const size = sizeIn(item.description) ?? (/sizes/i.test(item.description ?? "") ? null : sizeInName(name));
  if (!size || !parseSize(size)) return null;
  // "2/" $7.00: a multi-buy, priced per item; "or 3.99 each" is the single price
  const count = parseInt(item.pre_price_text?.match(/^\s*(\d+)\s*\/\s*$/)?.[1] ?? "1", 10);
  const price = count > 1 ? Math.round((total / count) * 100) / 100 : total;
  const each = count > 1 ? parseFloat(item.price_text?.match(/\bor\s+\$?(\d+(?:\.\d+)?)\s+each\b/i)?.[1] ?? "") : NaN;
  const off = count > 1 ? (each > price ? each - price : 0) : parseFloat(item.dollars_off);
  const start = item.valid_from?.slice(0, 10);
  const flyerStart = item.flyer_valid_from?.slice(0, 10);
  const brand = item.brand && !name.toLowerCase().startsWith(item.brand.toLowerCase()) ? item.brand : null;
  return {
    name,
    brand,
    price,
    regularPrice: off > 0 ? Math.round((price + off) * 100) / 100 : null,
    size,
    url: pageOf(item),
    ...offerOf(item, count > 1 ? `${count} for $${total.toFixed(2)}` : null),
    endsAt: item.valid_to?.slice(0, 10) ?? null,
    ...(start && flyerStart && start > flyerStart ? { startsAt: start } : {}),
  };
}

const LB_PER_KG = 2.20462;

/** An item priced per pound, as the price per kg: the description's when it agrees (Walmart's
 *  can give two: "$9.88/kg, $8.78/kg" for $3.98/lb), else worked out.
 *  @param {any} item @param {string} name @param {number} perLb @returns {import("./types.js").Item} */
function byWeight(item, name, perLb) {
  const worked = perLb * LB_PER_KG;
  const stated = [...(item.description ?? "").matchAll(/(\d+(?:\.\d+)?)\s*\/\s*kg\b/gi)]
    .map((m) => parseFloat(m[1]))
    .find((kg) => Math.abs(kg - worked) <= worked * 0.02);
  const price = stated ?? Math.round(worked * 100) / 100;
  const off = parseFloat(item.dollars_off);
  return {
    name,
    brand: null,
    price,
    regularPrice: off > 0 ? Math.round((((perLb + off) * price) / perLb) * 100) / 100 : null,
    size: "/kg",
    url: pageOf(item),
    ...offerOf(item, null),
    endsAt: item.valid_to?.slice(0, 10) ?? null,
  };
}

/** The deal's label: a multi-buy, a price for PC Optimum members only ("Member Price",
 *  "Members save $6"), or the sale's own ("SAVE 50%", "Rollback").
 *  @param {any} item @param {string | null} multi */
function offerOf(item, multi) {
  const members = /member/i.test(`${item.pre_price_text ?? ""} ${item.sale_story ?? ""}`);
  const offer = [multi, members ? "PC Optimum members" : null].filter(Boolean).join(", ") || item.sale_story;
  return offer ? { offer } : {};
}

/** The product page, without tracking parameters. @param {any} item @returns {string | null} */
function pageOf(item) {
  try {
    const url = new URL(item.ttm_url);
    return url.protocol === "https:" ? url.origin + url.pathname : null;
  } catch {
    return null;
  }
}

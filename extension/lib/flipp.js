// Walmart, through Flipp's app API (backflipp.wishabi.com). walmart.ca's flyer is a Flipp
// embed and its own pages answer scripts with a CAPTCHA, but the API that the Flipp app uses
// answers plain requests. It isn't documented, so it can change.
//
// - /flyers?postal_code=: the flyers for an area. Only the first three characters of the
//   postal code are sent, with a made-up "0A0" after them; it gives the same flyers.
// - /flyers/<id>: the flyer's items: name and price, but rarely a size.
// - /items/<id>: one item: the description holds the size ("Each. 454 g. #30303114."), and
//   dollars_off gives the regular price. One request per item, so they're cached by id
//   (ids are new each week).
//
// The flyer also sells toys, electronics and clothes, with nothing marking them, so only
// items with a weight, volume or sheet count are kept: those are groceries and household
// goods, and the ones a unit price helps with.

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
 * @param {any[]} flyers @param {string} merchant @param {Date} [now]
 * @returns {{ id: number, validTo: string } | null}
 */
export function pickFlyer(flyers, merchant, now = new Date()) {
  const t = now.getTime();
  const running = flyers
    .filter((f) => f.merchant === merchant && f.name === "Flyer")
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

const GROCERY_SIZE = /^(?:(\d+)\s*x\s*)?(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|sheets)$/i;
const SIZES = /(?:\d+\s*x\s*)?\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|sheets)\b(?!\s*per\b)/gi;

/**
 * The size in a description or name: "454 g", "16 x 100 g", "3.85 L". Null when there's none,
 * or when it offers a choice ("400 g or shreds 320 g", "Selected varieties and sizes"), which
 * gives no single unit price.
 * @param {string | null | undefined} text
 */
export function sizeIn(text) {
  if (!text) return null;
  const t = text.replace(/#[\d/\s.]+/g, " ").replace(/\s+/g, " ");
  if (/varieties and sizes|sizes vary/i.test(t)) return null;
  if (/\d\s*-\s*\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l|sheets)\b/i.test(t)) return null; // a range: "24 - 100 sheets"
  const found = [...new Set([...t.matchAll(SIZES)].map((m) => m[0].replace(/\s+/g, " ").toLowerCase()))];
  if (found.length !== 1) return null;
  const m = found[0].match(GROCERY_SIZE);
  if (!m) return null;
  const unit = m[3].toLowerCase() === "l" ? "L" : m[3].toLowerCase() === "ml" ? "mL" : m[3].toLowerCase();
  return `${m[1] ? `${m[1]} x ` : ""}${m[2].replace(",", ".")} ${unit}`;
}

/**
 * An item from its /items/<id> answer, or null when it has no grocery size.
 * @param {any} item @returns {import("./types.js").Item | null}
 */
export function parseFlippItem(item) {
  const name = item?.name?.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim();
  const price = parseFloat(item?.current_price);
  if (!name || !(price > 0)) return null;
  const size = sizeIn(item.description) ?? sizeIn(name);
  if (!size || !parseSize(size)) return null;
  const off = parseFloat(item.dollars_off);
  const brand = item.brand && !name.toLowerCase().startsWith(item.brand.toLowerCase()) ? item.brand : null;
  /** @type {string | null} */
  let url = null;
  try { url = item.ttm_url ? new URL(item.ttm_url).origin + new URL(item.ttm_url).pathname : null; } catch {}
  return {
    name,
    brand,
    price,
    regularPrice: off > 0 ? Math.round((price + off) * 100) / 100 : null,
    size,
    url,
    ...(item.sale_story ? { offer: item.sale_story } : {}),
    endsAt: item.valid_to?.slice(0, 10) ?? null,
  };
}

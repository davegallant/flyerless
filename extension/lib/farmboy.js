// Farm Boy (www.farmboy.ca). The weekly flyer is a Flipp embed, but the site also serves a
// plain "specials list" page per store, server-rendered, which answers ordinary requests:
// <li> items with name, size and price spans. Stores are picked by name; each belongs to a
// flyer "region" (the store menu marks version-2 stores). The site's robots.txt asks for
// 10 s between requests. Regex-based because the service worker has no DOMParser.

import { unescapeHtml } from "./metro.js";

export const FARMBOY_ORIGIN = "https://www.farmboy.ca";
export const FARMBOY_DELAY_MS = 10_000; // robots.txt: Crawl-delay: 10

const LIST = `${FARMBOY_ORIGIN}/weekly-flyer-specials/simple-flyer/`;

export const specialsUrl = (store, region) =>
  `${LIST}?region=${encodeURIComponent(region)}&store=${encodeURIComponent(store)}&preview=false`;
export const storeMenuUrl = () => LIST;

const text = (html) => unescapeHtml((html ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
const span = (cls, html) => html.match(new RegExp(`<span class="${cls}">([\\s\\S]*?)</span>`))?.[1] ?? null;

/** The store menu: [{ name, region }]. */
export function parseStoreMenu(html) {
  return [...html.matchAll(/<option value="\d+" data-is-version-2="(true|false)"\s*>([^<]+)<\/option>/g)]
    .map(([, v2, name]) => ({ name: unescapeHtml(name).trim(), region: v2 === "true" ? "Flyer Version 2" : "Flyer Version 1" }));
}

/**
 * The specials list: items. Prices are per item or package, or by weight ("/ 100g",
 * "/ lb"), which become a per-kg price with size "/kg"; "4 / $5.00" is a multi-buy, priced
 * per item. There's no regular price.
 */
const MONTH = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };

/** The last day of the specials, from "Valid December 3rd to December 9th, 2026", or null. */
export function specialsEnd(html) {
  const m = html.match(/Valid\s+[A-Za-z]+\s+\d+(?:st|nd|rd|th)?(?:,\s*\d{4})?\s+to\s+([A-Za-z]+)\s+(\d+)(?:st|nd|rd|th)?,?\s*(\d{4})/i);
  const month = m && MONTH[m[1].toLowerCase()];
  return month ? `${m[3]}-${String(month).padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}

export function parseFarmBoyPage(html) {
  const items = [];
  const seen = new Set();
  for (const [li] of html.matchAll(/<li role="listitem"[\s\S]*?<\/li>/g)) {
    // the name span may hold a nested ", product of ..." span; keep just the name
    const name = text(li.match(/<span class="name">([^<]*)/)?.[1]);
    const sub = text(span("sub-text", li));
    const per = text(span("per-text", li));
    const price = parseFloat(text(span("price", li)).replace(/[^0-9.]/g, ""));
    const tag = text(span("price-tag", li)).replace(/^\/\s*/, "").toLowerCase();
    if (!name || Number.isNaN(price)) continue;
    let size = text(span("size", li)) || null;
    let shelf = price;
    let offer = per && /\$/.test(per) ? per : null;
    // "4 / $5.00": four for $5.00, so $1.25 each
    const multiple = parseInt(text(span("multiple", li)), 10);
    if (multiple > 1) {
      shelf = Math.round((price / multiple) * 100) / 100;
      offer = `${multiple} for $${price.toFixed(2)}`;
    }
    // counts as sizes: "pkg of 12", "1 dozen", "10 stem"; a lone item sold each is one
    if (!size || /^\d+\s*(stems?|dozen)$/i.test(size)) {
      const counted = [size, per, sub].map((t) => t?.match(/pkg of (\d+)|(\d+)\s*dozen|(\d+)\s*stems?/i)).find(Boolean);
      if (counted) size = `${counted[1] ?? (counted[2] ? counted[2] * 12 : counted[3])} ea`;
      else if (!size && tag === "ea") size = "1 ea";
    }
    if (tag === "100g") { shelf = Math.round(price * 1000) / 100; size = "/kg"; }
    else if (tag === "lb") { shelf = Math.round((price / 0.45359237) * 100) / 100; size = "/kg"; }
    else if (tag === "kg") size = "/kg";
    const full = sub ? `${name}, ${sub}` : name;
    const key = `${full}|${size}|${shelf}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      name: full,
      brand: null, // the name already starts with the brand
      price: shelf,
      regularPrice: null,
      size,
      ...(offer ? { offer } : {}),
    });
  }
  return items;
}

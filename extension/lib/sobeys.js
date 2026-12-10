// Sobeys Inc. sites (Sobeys, FreshCo, Safeway, Thrifty Foods). Their flyer pages are filled
// from an Algolia search index of products with their promotions, which only answers the
// sites' own pages, so the requests go through one (see fetchSobeysFlyer). It isn't
// documented, so this can break when the sites change. (The sites' own store finder needs a
// token their page scripts make, so stores are found from their public store pages instead.)
// The Algolia keys are the public, search-only keys each site embeds in its own pages.

import { localDay } from "./schedule.js";

export const SOBEYS_SITES = {
  sobeys: { origin: "https://www.sobeys.com", algoliaKey: "fe555974f588b3e76ad0f1c548113b22" },
  freshco: { origin: "https://www.freshco.com", algoliaKey: "425f09dfeda73e59bc3630b634257242" },
  safeway: { origin: "https://www.safeway.ca", algoliaKey: "626ed0e489d96920499cef24b4dd25d6" },
  thrifty: { origin: "https://www.thriftyfoods.com", algoliaKey: "34c3bac5247a585729ec577158f421d0" },
};
/**
 * `fetch` makes requests from a page on the site (see offscreen.js), where its search index
 * answers them as it does for the site's own pages.
 * Returns { store: { id, name }, hits }: every product with a promotion running now at the
 * store (the flyer, and a bit more).
 *
 * The store is `known` if given; otherwise the one nearest `point`, found from the site's
 * public store pages (listed in its stores sitemap, each with its number and coordinates).
 * Pages named after the area's town (`words`) are read first; all of them if none is close.
 */
export async function fetchSobeysFlyer(algoliaKey, point, words, known, fetch) {
  const getJson = async (url, init) => {
    const res = await fetch(url, init);
    if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
    return res.json();
  };
  let store = known;
  if (!store) {
    const sitemap = await (await fetch("/sitemap/stores/sitemap.xml")).text();
    const pages = [...sitemap.matchAll(/<loc>([^<]*\/stores\/[^<]*)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
    const rad = Math.PI / 180;
    const km = (a, b) => 6371 * 2 * Math.asin(Math.sqrt(Math.sin(((b[0] - a[0]) * rad) / 2) ** 2 +
      Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(((b[1] - a[1]) * rad) / 2) ** 2));
    const decode = (t) => new DOMParser().parseFromString(t, "text/html").documentElement.textContent;
    // read store pages a few at a time; each has the store number and coordinates
    const nearest = async (paths) => {
      /** @type {{ id: string, name: string, km: number } | null} */
      let best = null;
      for (let i = 0; i < paths.length; i += 6) {
        const htmls = await Promise.all(paths.slice(i, i + 6).map(async (p) => (await fetch(p)).text()));
        for (const html of htmls) {
          const id = html.match(/set_preferred_store_number=(\d+)/)?.[1];
          const lat = parseFloat(html.match(/"latitude":"?(-?[\d.]+)/)?.[1]);
          const lng = parseFloat(html.match(/"longitude":"?(-?[\d.]+)/)?.[1]);
          if (!id || Number.isNaN(lat) || Number.isNaN(lng)) continue;
          const name = decode(html.match(/<title>([^<|]*)/)?.[1] ?? id).replace(/^Visit\s+|\s+Store$/g, "").trim();
          const d = km(point, [lat, lng]);
          if (!best || d < best.km) best = { id, name, km: d };
        }
      }
      return best;
    };
    // pages named after the town first; if none is close, every store page
    let best = await nearest(pages.filter((p) => words.some((w) => p.includes(w))));
    if (!best || best.km > 25) best = await nearest(pages);
    if (!best) throw new Error("couldn't find a store near that postal code");
    store = { id: best.id, name: best.name };
  }
  const now = Math.floor(Date.now() / 1000);
  const filters = `storeId:${store.id} AND isVisible:true AND isMassOffers:false AND promotions.startDate<=${now}` +
    ` AND promotions.endDate>=${now} AND NOT hidePromotions:true AND promotions.source:VKA0`;
  const hits = [];
  for (let page = 0; page < 20; page++) {
    const { results } = await getJson("https://acsyshf8au-dsn.algolia.net/1/indexes/*/queries", {
      method: "POST",
      headers: { "x-algolia-api-key": algoliaKey, "x-algolia-application-id": "ACSYSHF8AU" },
      body: JSON.stringify({ requests: [{ indexName: "dxp_product_en", filters, hitsPerPage: 1000, page }] }),
    });
    hits.push(...results[0].hits);
    if (page + 1 >= results[0].nbPages) break;
  }
  return { store, hits };
}

// Sobeys writes sizes as "2000 G", "1890 ML", "12 x 100 G", "1 EA"; show them the usual way:
// "2 kg", "1.89 L", "12 x 100 g", "1 ea". Anything else passes through.
export function formatSize(size) {
  const m = size.match(/^(\d+\s*x\s*)?(\d+(?:\.\d+)?)\s*(G|KG|ML|L|EA|UN)$/i);
  if (!m) return size;
  const [, pack = "", num, unit] = m;
  let n = parseFloat(num);
  let u = unit.toLowerCase();
  if (u === "g" && n >= 1000) { n /= 1000; u = "kg"; }
  if (u === "ml" && n >= 1000) { n /= 1000; u = "L"; }
  if (u === "ml") u = "mL";
  if (u === "l") u = "L";
  if (u === "un") u = "ea";
  return `${pack.replace(/\s*x\s*/i, " x ")}${+n.toFixed(3)} ${u}`;
}

// The size at the end of a product name, as on the label: "... 12 x 341 ml (cans)".
const NAME_SIZE = /(?:(\d+)\s*x\s*)?(\d+(?:\.\d+)?)\s*(g|kg|ml|l)(?:\s*\([^)]*\))?$/i;
const kind = (size) => (/\b(k?g)$/i.test(size) ? "mass" : /\b(m?l)$/i.test(size) ? "volume" : "other");

/** The size to show: Sobeys' size fields, unless the name ends with a size of the same kind
 *  (or the fields only count items). The fields are sometimes per item of a pack
 *  ("12 x 28.417 mL" for 12 cans of 341 ml) or a count ("330 ea" for a 330 ml bottle). */
export function pickSize(name, fieldSize) {
  const m = name.match(NAME_SIZE);
  if (!m) return fieldSize;
  const fromName = formatSize(`${m[1] ? `${m[1]} x ` : ""}${m[2]} ${m[3]}`);
  if (!fieldSize) return fromName;
  const k = kind(fieldSize);
  return k === "other" || k === kind(fromName) ? fromName : fieldSize;
}

const num = (v) => (v == null || v === "" ? null : parseFloat(v));

/**
 * Turn Algolia hits into items. Each hit has the regular price (`price`), the size
 * (`itemAmountValue` + `itemAmountUnit`, `numberOfItemsInPack`) and promotions, each with
 * rewards. Decoded by comparing with what the flyer page shows:
 * - source VKA0, reward 4 "Customer Price" (5 = per kg), condition QTY n: the sale price,
 *   or "n for $x" when n > 1
 * - reward 4 "PRICE" for members (membershipLevelText "Y..."): member price, in cents
 * - reward 7 "Points": Scene+ points; reward 2 "% OFF": percent off the regular price
 * The product page is <origin>/products/<pageSlug>.
 */
/** @param {any[]} hits @param {number} [now] @param {string | null} [origin] @returns {import("./types.js").Item[]} */
export function parseSobeysHits(hits, now = Math.floor(Date.now() / 1000), origin = null) {
  const items = [];
  const seen = new Set();
  for (const h of hits) {
    const name = h.name?.replace(/\s+/g, " ").trim();
    const regular = num(h.price);
    if (!name || regular == null) continue;
    let price = regular;
    /** @type {number | null} */
    let ends = null; // when the price set by a promotion ends, in seconds
    let perKg = h.uom === "KG";
    const notes = [];
    for (const p of h.promotions ?? []) {
      if (p.startDate > now || p.endDate < now) continue;
      const qty = num(p.promotionCondition?.find((c) => c.conditionShortDesc === "QTY")?.value1Value20?.[0]?.value_1) ?? 1;
      for (const r of p.promotionReward ?? []) {
        const v = num(r.value1Value20?.[0]?.value_1);
        if (v == null) continue;
        const member = /^Y/.test(r.membershipLevelText ?? "");
        if (p.source === "VKA0" && (r.rewardType === 4 || r.rewardType === 5) && !member) {
          if (r.rewardType === 5) perKg = true;
          if (qty > 1) {
            // "2 for $5.00": priced per item, the single price as the regular one
            notes.push(`${qty} for $${v.toFixed(2)}`);
            price = Math.min(price, Math.round((v / qty) * 100) / 100);
          } else price = Math.min(price, v);
          ends = Math.min(ends ?? Infinity, p.endDate);
        } else if (r.rewardType === 4 && member) {
          notes.push(`Member price $${(v / 100).toFixed(2)}`);
        } else if (r.rewardType === 7) {
          notes.push(`${v} Scene+ points`);
        } else if (r.rewardType === 2 && !member) {
          price = Math.min(price, Math.round(regular * (100 - v)) / 100);
          ends = Math.min(ends ?? Infinity, p.endDate);
        }
      }
    }
    const pack = h.numberOfItemsInPack > 1 ? `${h.numberOfItemsInPack} x ` : "";
    const size = perKg ? "/kg" : pickSize(name, h.itemAmountValue ? formatSize(`${pack}${h.itemAmountValue} ${h.itemAmountUnit}`) : null);
    const key = `${name}|${size}|${price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      name,
      brand: null, // the name already starts with the brand
      price,
      regularPrice: regular > price ? regular : null,
      size,
      url: origin && h.pageSlug ? `${origin}/products/${encodeURIComponent(h.pageSlug)}` : null,
      // the last second of the promotion; a midnight end counts as the day before
      endsAt: price < regular && ends != null && Number.isFinite(ends) ? localDay(new Date((ends - 1) * 1000)) : null,
      ...(notes.length ? { offer: notes.join(" · ") } : {}),
    });
  }
  return items;
}

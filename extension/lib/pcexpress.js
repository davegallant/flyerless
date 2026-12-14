// Loblaw's PC Express sites (No Frills, Real Canadian Superstore, Loblaws, Zehrs, Atlantic
// Superstore, Dominion, Your Independent Grocer, Maxi, Provigo). Their
// flyer pages are filled from PC Express' API (api.pcexpress.ca), which the pages call
// themselves: pickup-locations lists every store of a banner with its coordinates, and
// flyersPage returns a store's flyer items 48 at a time. It only answers the sites' own
// pages, so its requests go through one (see fetchPcxFlyer). It isn't documented, so this
// can break when the sites change. The API key is the public one the sites embed in their
// own pages.

import { MAX_STORE_KM, distanceKm } from "./geo.js";
import { pause } from "./polite.js";
import { formatSize as format } from "./units.js";

// banner id (as the API names it) -> the site whose page the requests go through, and the
// banner's merchant name on Flipp (the fallback when PC Express has no flyer)
export const PCX_BANNERS = {
  nofrills: { origin: "https://www.nofrills.ca", flipp: "No Frills" },
  superstore: { origin: "https://www.realcanadiansuperstore.ca", flipp: "Real Canadian Superstore" },
  loblaw: { origin: "https://www.loblaws.ca", flipp: "Loblaws" },
  zehrs: { origin: "https://www.zehrs.ca", flipp: "Zehrs" },
  rass: { origin: "https://www.atlanticsuperstore.ca", flipp: "Atlantic Superstore" }, // Atlantic Superstore: NS, NB, PE
  dominion: { origin: "https://www.newfoundlandgrocerystores.ca", flipp: "Dominion" }, // Dominion: NL
  independent: { origin: "https://www.yourindependentgrocer.ca", flipp: "Your Independent Grocer" },
  maxi: { origin: "https://www.maxi.ca", flipp: "Maxi" }, // QC, and 2 in NB
  provigo: { origin: "https://www.provigo.ca", flipp: "Provigo" }, // QC
};

// The flyer's aisles ("Aisle" filter) to read. Superstore's flyer is two-thirds general
// merchandise (beauty, home & kitchen, toys); only these aisles are groceries.
export const GROCERY_AISLES = /^(food|household supplies|baby|pet food)/i;

/** The aisle codes to fetch from a flyer page's filter groups, or [null] (everything) when
 *  the page has no aisle filter or none of its aisles look like groceries. */
export function groceryAisles(filterGroups) {
  const aisles = (filterGroups ?? []).find((g) => g.code === "category")?.values ?? [];
  const codes = aisles.filter((v) => GROCERY_AISLES.test(v.name) && v.count > 0).map((v) => v.code);
  return codes.length ? codes : [null];
}

/**
 * `fetch` makes requests from a page on the banner's site (see offscreen.js), where PC
 * Express' API accepts them as it does from the site's own pages. Finds the banner's store
 * nearest `point` (or uses `known`) and returns { store: { id, name }, tiles }: every flyer
 * item there, as tile fields for parsePcxTiles. If the nearest store is farther than
 * MAX_STORE_KM, returns { store: null, nearestKm }.
 */
export async function fetchPcxFlyer(banner, [lat, lng], known, fetch) {
  const API = "https://api.pcexpress.ca/pcx-bff/api";
  const headers = {
    "x-apikey": "C1xujSegT5j3ap3yexJjqhOfELwGKYvz",
    "x-application-type": "Web",
    "x-loblaw-tenant-id": "ONLINE_GROCERIES",
    "x-channel": "web",
    "Business-User-Agent": "PCXWEB",
    "Accept-Language": "en",
  };
  // the API now and then answers 502/503; try again after a pause, twice at most
  const getJson = async (url, init = {}) => {
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(url, { ...init, headers: { ...headers, ...init.headers } });
      if (res.ok) return res.json();
      if (res.status < 500 || attempt === 2) throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  };
  let store = known;
  if (!store) {
    const stores = (await getJson(`${API}/v1/pickup-locations?bannerIds=${banner}`))
      .filter((s) => s.locationType === "STORE" && s.visible !== false && s.geoPoint)
      .map((s) => ({ id: s.storeId, name: s.name, km: distanceKm([lat, lng], [s.geoPoint.latitude, s.geoPoint.longitude]) }))
      .sort((a, b) => a.km - b.km);
    if (!stores.length || stores[0].km > MAX_STORE_KM) return { store: null, nearestKm: stores[0] ? Math.round(stores[0].km) : null };
    store = { id: stores[0].id, name: stores[0].name };
  }

  const d = new Date();
  const date = `${String(d.getDate()).padStart(2, "0")}${String(d.getMonth() + 1).padStart(2, "0")}${d.getFullYear()}`;
  const page = async (from, aisle = null, withFilters = false) => {
    const body = {
      fulfillmentInfo: { storeId: store.id, pickupType: "STORE", offerType: "OG", date, timeSlot: null },
      listingInfo: { filters: aisle ? { category: [aisle] } : {}, sort: {}, pagination: { from }, includeFiltersInResponse: withFilters },
      banner,
    };
    const res = await getJson(`${API}/v2/flyersPage`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const data = res.layout?.sections?.productListingSection?.components?.[0]?.data;
    if (!data?.productGrid) throw new Error("unexpected response from PC Express");
    return withFilters ? { grid: data.productGrid, filterGroups: data.filterGroups } : data.productGrid;
  };
  // each aisle's first page says how many pages it has; fetch the rest a few at a time
  const readAisle = async (aisle, first) => {
    const grids = [first];
    const perPage = first.productTiles.length;
    const pages = first.pagination?.hasMore ? Math.min(Math.ceil((first.pagination?.totalResults ?? 0) / (perPage || 1)), 300) : 1;
    for (let p = 2; p <= pages; p += 4) {
      const batch = [];
      for (let q = p; q < p + 4 && q <= pages; q++) batch.push(page(q, aisle));
      grids.push(...(await Promise.all(batch)));
      if (p + 4 <= pages) await pause(500); // as between Metro's pages
    }
    return grids;
  };
  // the unfiltered first page lists the flyer's aisles
  const { grid: all, filterGroups } = await page(1, null, true);
  const grids = [];
  for (const aisle of groceryAisles(filterGroups)) grids.push(...(await readAisle(aisle, aisle ? await page(1, aisle) : all)));

  const tiles = [];
  const seen = new Set(); // an item could be listed in two aisles
  for (const t of grids.flatMap((g) => g.productTiles)) {
    if (seen.has(t.productId)) continue;
    seen.add(t.productId);
    // the API's tile, as the text the page shows for it
    const sale = t.pricing?.wasPrice ? `sale: $${t.pricing.price}` : null;
    tiles.push({
      id: t.productId,
      brand: t.brand || null,
      title: t.title,
      sale,
      was: t.pricing?.wasPrice ?? null,
      regular: sale ? null : t.pricing?.displayPrice ?? (t.pricing?.price ? `$${t.pricing.price}` : null),
      size: t.packageSizing ?? null,
      deal: t.deal?.type === "SALE" ? null : t.deal?.text ?? null,
      ends: t.deal?.expiryDate?.slice(0, 10) ?? null, // "2026-12-09T00:00:00Z": the last day
      link: t.link ?? null,
    });
  }
  return { store, tiles };
}

const amount = (s) => {
  const m = s?.match(/\$(\d+(?:\.\d+)?)|(\d+)¢/);
  return m ? (m[1] ? parseFloat(m[1]) : parseInt(m[2], 10) / 100) : null;
};

// "6x93.0 ml" -> "6 x 93 mL", "1.89 l" -> "1.89 L", "1.4 kg" stays.
export const formatSize = (/** @type {string} */ size) => format(size);

/** The product page: `link` is a path on `origin`; anything that would leave it is dropped. */
export function productUrl(/** @type {string | null} */ origin, /** @type {string | null | undefined} */ link) {
  if (!origin || !link?.startsWith("/") || link.startsWith("//")) return null;
  try {
    const url = new URL(link, origin);
    return url.origin === origin ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Tile text: sale "sale: $3.47" with was ", formerly: $4.00", or just regular "$1.97";
 * size "1.4 kg, $0.50/100g" (size, then the site's unit price). Produce by weight reads
 * "about $4.68" with size "$6.59/1kg $2.99/1lb": the shelf price is per kg, so use that.
 * Deals other than a plain sale come as text, with the regular price as the tile's price:
 * "2 FOR $8.00", "$3.50 MIN 2" (each, when you buy 2), priced here per item; or with the
 * deal price as the tile's price: "Limit 4, after limit $7.69". `link` is the product page's path on `origin`.
 */
/** @param {any[]} tiles @param {string | null} [origin] @returns {import("./types.js").Item[]} */
export function parsePcxTiles(tiles, origin = null) {
  const items = [];
  for (const t of tiles) {
    const name = t.title?.trim();
    let price = amount(t.sale) ?? amount(t.regular);
    if (!name || price == null) continue;
    /** @type {number | null} */
    let regular = t.sale ? amount(t.was) : null;
    /** @type {string | null} */
    let offer = null;
    const multi = t.deal?.match(/^(\d+)\s+for\s+\$(\d+(?:\.\d+)?)/i);
    const min = t.deal?.match(/^\$(\d+(?:\.\d+)?)\s+min\s+(\d+)/i);
    const limit = t.deal?.match(/^limit\s+(\d+),\s*after limit\s+\$(\d+(?:\.\d+)?)/i);
    if (multi || min) {
      // priced per item when you buy the quantity; the single price becomes the regular one
      const each = multi ? Math.round((+multi[2] / +multi[1]) * 100) / 100 : +min[1];
      if (each < price) {
        regular = Math.max(regular ?? 0, price);
        price = each;
      }
      offer = multi ? `${multi[1]} for $${(+multi[2]).toFixed(2)}` : `when you buy ${min[2]}`;
    } else if (limit) {
      offer = `limit ${limit[1]}`;
      regular = parseFloat(limit[2]);
    }
    let size = t.size ? t.size.split(",")[0].trim() : null;
    const perKg = t.size?.match(/^\$(\d+(?:\.\d+)?)\/1?kg\b/i);
    if (perKg) {
      // the tile's prices are estimates for a typical piece; scale the regular price to match
      const kg = parseFloat(perKg[1]);
      regular = regular ? Math.round((kg * regular / price) * 100) / 100 : null;
      price = kg;
      size = "/kg";
    } else if (size) {
      size = formatSize(size);
    }
    items.push({ name, brand: t.brand || null, price, regularPrice: regular != null && regular > price ? regular : null, size, url: productUrl(origin, t.link),
      endsAt: t.ends ?? null, ...(offer ? { offer } : {}) });
  }
  return items;
}

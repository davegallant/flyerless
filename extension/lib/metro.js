// Metro Inc. sites (Metro, Food Basics, Super C) share one platform: a server-rendered
// "online grocery flyer" grid at <site>/en/online-grocery/flyer, flyer-page-2, ...
// Each product tile carries brand, name, size and prices in stable markup, so no LLM.
// Regex-based on purpose: the background service worker has no DOMParser.

export const SITES = {
  metro: "https://www.metro.ca",
  foodbasics: "https://www.foodbasics.ca",
  superc: "https://www.superc.ca",
};

const TILE_SPLIT = 'class="default-product-tile';

// Only the printed flyer's products ("Flyer & Deals"; "All Deals" adds every promotion, about
// eight times as many), A to Z: in the default "relevance" order products move between
// pages from one request to the next, so pages repeat some and skip others.
export const FLYER_QUERY = "?sortOrder=name-asc&filter=%3Aname-asc%3Adeal%3AFlyer+%26+Deals";

export function pageUrl(site, page) {
  const base = `${site.replace(/\/$/, "")}/en/online-grocery`;
  return `${page === 1 ? `${base}/flyer` : `${base}/flyer-page-${page}`}${FLYER_QUERY}`;
}

/** The last page number in the page's pagination ("go to page 36"), or 1. */
export function lastPage(html) {
  return Math.max(1, ...[...html.matchAll(/aria-label="go to page (\d+)"/g)].map((m) => +m[1]));
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function unescapeHtml(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

function first(pattern, text) {
  const m = text.match(pattern);
  return m ? unescapeHtml(m[1].replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim() : null;
}

const attr = (name) => new RegExp(`data-${name}="([^"]*)"`);

/**
 * Parse product tiles. Pass the same `seen` Set across pages to skip repeats. `site` (the
 * origin) makes each item's `url`, its product page.
 * @param {string} html @param {Set<string>} [seen] @param {string | null} [site]
 * @returns {import("./types.js").Item[]}
 */
export function parsePage(html, seen = new Set(), site = null) {
  const items = [];
  for (const tile of html.split(TILE_SPLIT).slice(1)) {
    const code = first(attr("product-code"), tile);
    if (seen.has(code)) continue; // the featured carousel repeats on every page
    seen.add(code);
    const name = first(/class="head__title"[^>]*>([\s\S]*?)<\/span>/, tile) || first(attr("product-name"), tile);
    const price = first(/data-main-price="([\d.]+)"/, tile);
    if (!name || !price) continue;
    let size = first(/class="head__unit-details"[^>]*>([\s\S]*?)<\/span>/, tile);
    let priceN = parseFloat(price);
    const before = first(/class="pricing__before-price"[^>]*>([\s\S]*?)<\/div>/, tile) ?? "";
    let regular = before.match(/\$([\d.]+)/) ? parseFloat(before.match(/\$([\d.]+)/)[1]) : null;
    if (first(attr("is-weighted"), tile) === "true") {
      // sold by weight: prices are shown as "$x.xx /kg"
      const secondary = first(/class="pricing__secondary-price[^"]*"[^>]*>([\s\S]*?)<\/div>/, tile) ?? "";
      const m = secondary.match(/\$([\d.]+)\s*\/\s*kg/);
      if (m) {
        priceN = parseFloat(m[1]);
        size = "/kg";
        const r = before.match(/\$([\d.]+)\s*\/\s*kg/);
        regular = r ? parseFloat(r[1]) : null;
      }
    }
    const path = tile.match(/href="(\/[^"]*\/p\/[^"]*)"/)?.[1];
    const url = site && path ? `${site.replace(/\/$/, "")}${unescapeHtml(path)}` : null;
    items.push({ name, brand: first(attr("product-brand"), tile) || null, price: priceN, regularPrice: regular, size, url });
  }
  return items;
}

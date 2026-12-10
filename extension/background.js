// Service worker: fetches each store's flyer on a schedule and keeps it in
// chrome.storage.local.

import { buildRows, flyerWeek, pruneHistory } from "./lib/catalog.js";
import { SITES, lastPage, pageUrl, parsePage } from "./lib/metro.js";
import { distanceKm, locate, placeWords, province } from "./lib/geo.js";
import { FARMBOY_DELAY_MS, parseFarmBoyPage, parseStoreMenu, specialsEnd, specialsUrl, storeMenuUrl } from "./lib/farmboy.js";
import { flyerWeekEnd, hasEnded, isStale, lastFlyerStart, localDay, nextFlyerStart } from "./lib/schedule.js";
import { MAX_STORE_KM, PCX_BANNERS, parsePcxTiles } from "./lib/pcexpress.js";
import { SOBEYS_SITES, parseSobeysHits } from "./lib/sobeys.js";
import { getLocal, getLocals, getSession } from "./lib/storage.js";
import { FLIPP_AT_ONCE, FLIPP_DELAY_MS, flyerItemIds, flyerUrl, flyersUrl, itemUrl, parseFlippItem, pickFlyer, uniqueItems } from "./lib/flipp.js";
import { pause, politeFetch } from "./lib/polite.js";
import { runJob } from "./frames.js";

/** @typedef {import("./lib/types.js").Settings} Settings */
/** @typedef {import("./lib/types.js").Store} Store */
/** @typedef {import("./lib/types.js").Status} Status */
/** @typedef {import("./lib/types.js").Row} Row */

// Metro sites: pages fetched at once, the pause between batches (be polite), and a cap
// (a flyer has ~35 pages)
const PAGES_AT_ONCE = 4;
const PAGE_DELAY_MS = 500;
const MAX_PAGES = 200;

/** @type {Settings & { stores: Store[] }} */
export const DEFAULT_SETTINGS = {
  stores: [
    // These sites pick the flyer by cookie, not distance, so they're limited to their provinces.
    { id: "metro", name: "Metro", kind: "metro", site: "metro", provinces: ["ON", "QC"], enabled: true },
    { id: "foodbasics", name: "Food Basics", kind: "metro", site: "foodbasics", provinces: ["ON"], enabled: true },
    { id: "superc", name: "Super C", kind: "metro", site: "superc", provinces: ["QC"], enabled: true },
    // Akamai blocks scripted requests to these sites' pages; they're read from their APIs.
    { id: "nofrills", name: "No Frills", kind: "pcexpress", banner: "nofrills", enabled: true },
    { id: "superstore", name: "Superstore", kind: "pcexpress", banner: "superstore", enabled: true },
    { id: "loblaws", name: "Loblaws", kind: "pcexpress", banner: "loblaw", enabled: true },
    { id: "zehrs", name: "Zehrs", kind: "pcexpress", banner: "zehrs", enabled: true },
    { id: "freshco", name: "FreshCo", kind: "sobeys", site: "freshco", enabled: true },
    { id: "sobeys", name: "Sobeys", kind: "sobeys", site: "sobeys", enabled: true },
    // Farm Boy's site answers ordinary requests; read directly, 10 s apart as it asks.
    { id: "farmboy", name: "Farm Boy", kind: "farmboy", enabled: true },
    // walmart.ca answers scripts with a CAPTCHA; its flyer comes from Flipp's app API.
    { id: "walmart", name: "Walmart", kind: "flipp", merchant: "Walmart", enabled: true },
  ],
};

// Stores update in parallel, so storage that's read, changed and written back (status,
// price history, store choices) goes through a lock: one change at a time, in order.
/** @returns {<T>(fn: () => Promise<T>) => Promise<T>} */
function lock() {
  /** @type {Promise<unknown>} */
  let chain = Promise.resolve();
  return (fn) => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => {});
    return run;
  };
}
const statusLock = lock();
const historyLock = lock();
const choiceLock = lock();

// Stored settings hold the postal code and each store's on/off choice; store definitions
// always come from the code.
/** @returns {Promise<Settings>} */
async function getSettings() {
  const settings = await getLocal("settings");
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  const enabled = Object.fromEntries((settings?.stores ?? []).map((s) => [s.id, s.enabled]));
  merged.stores = DEFAULT_SETTINGS.stores.map((s) => ({ ...s, enabled: enabled[s.id] ?? s.enabled }));
  return merged;
}

/** A change to the status; `log` adds a line, `finished` marks a store done. */
/** @param {Omit<Status, "log"> & { log?: string, finished?: string }} patch */
function setStatus(patch) {
  return statusLock(async () => {
    const status = (await getSession("status")) ?? {};
    /** @type {Status & { finished?: string }} */
    const next = { ...status, ...patch, log: status.log, at: Date.now() };
    if (patch.log) next.log = [...(status.log ?? []), patch.log].slice(-30);
    // stores run a few at once: keep each one's latest message until it finishes
    if (patch.store && patch.message) next.active = { ...status.active, [patch.store]: patch.message };
    if (patch.finished) {
      next.active = { ...status.active };
      delete next.active[patch.finished];
      next.done = (status.done ?? 0) + 1;
      delete next.finished;
    }
    await chrome.storage.session.set({ status: next });
  });
}

/** @param {string} id @param {import("./lib/storage.js").StoreChoice} choice */
function saveStoreChoice(id, choice) {
  return choiceLock(async () => {
    const storeChoice = (await getLocal("storeChoice")) ?? {};
    await chrome.storage.local.set({ storeChoice: { ...storeChoice, [id]: choice } });
  });
}

// Bump when saved rows change, so older saves are fetched again (2: product links;
// 3: multi-buys priced per item; 4: grocery aisles only for Loblaw banners, Sobeys sizes from
// names, doses per tablet; 5: sale end dates).
const ROWS_FORMAT = 5;

function saveRows(store, source, items) {
  // each store's price history is its own entry, so saving one store doesn't rewrite the rest
  const key = /** @type {`history:${string}`} */ (`history:${store.id}`);
  return historyLock(async () => {
    const history = (await getLocal(key)) ?? {};
    const week = flyerWeek(lastFlyerStart());
    const rows = buildRows(store.name, items, history, week);
    await chrome.storage.local.set({
      [key]: pruneHistory(history, week),
      [`rows:${store.id}`]: { store: store.name, source, ingestedAt: new Date().toISOString(), format: ROWS_FORMAT, rows },
    });
    return rows;
  });
}

async function fetchPage(site, page) {
  const res = await politeFetch(pageUrl(site, page), { credentials: "include" });
  if (!res.ok) throw new Error(`HTTP ${res.status} on page ${page}`);
  return res.text();
}

// A flyer is ~35 pages of ~42 products, so fetch a few in parallel.
async function fetchMetroSite(store) {
  const site = SITES[store.site] ?? store.site;
  const batch = PAGES_AT_ONCE;
  const seen = new Set();
  // page 1 says how many pages there are; every page also repeats a featured carousel,
  // which `seen` skips
  const first = await fetchPage(site, 1);
  const last = Math.min(lastPage(first), MAX_PAGES);
  let items = parsePage(first, seen, site);
  for (let start = 2; start <= last; start += batch) {
    const nums = Array.from({ length: Math.min(batch, last - start + 1) }, (_, i) => start + i);
    const htmls = await Promise.all(nums.map((n) => fetchPage(site, n)));
    for (const html of htmls) items = items.concat(parsePage(html, seen, site));
    await setStatus({ store: store.name, message: `page ${nums.at(-1)} of ${last} · ${items.length} items` }); // also keeps the worker alive
    await pause(PAGE_DELAY_MS);
  }
  if (!items.length) throw new Error("no products found; the page layout may have changed");
  // the grid has no dates; these flyers run Thursday to Wednesday
  const endsAt = flyerWeekEnd();
  const rows = await saveRows(store, site, items.map((i) => ({ ...i, endsAt: i.regularPrice ? endsAt : null })));
  return { rows, name: store.name };
}

// Sobeys, FreshCo and the Loblaw banners fill their flyer pages from APIs that only answer requests
// from the sites' own pages. So the requests go through a page on the site: its robots.txt,
// in a hidden frame of an offscreen document (no window, no tab; see offscreen.js). The
// store is the one nearest the postal code in settings.

/** An error that skips a store rather than failing it (no postal code, no store nearby). */
const skipped = (message) => Object.assign(new Error(message), { skip: true });

/** postal area -> [lat, lng, place] */
/** @type {Record<string, [number, number, string]> | null} */
let fsaTable = null;
async function areaFor(postal) {
  if (!postal) throw skipped("needs a postal code (settings, the gear at the top), skipped");
  const table = (fsaTable ??= await (await fetch(chrome.runtime.getURL("data/fsa.json"))).json());
  const area = locate(postal, /** @type {NonNullable<typeof fsaTable>} */ (table));
  if (!area) throw new Error(`unknown postal code ${postal}`);
  return area;
}

const HIDDEN_FRAME_HOSTS = [...Object.values(PCX_BANNERS), ...Object.values(SOBEYS_SITES)].map((s) => s.origin).map((o) => new URL(o).host);

// Chrome's service worker has no DOM, so the frames live in an offscreen document. Firefox has
// no offscreen API, but its background is a page that can hold the frames itself.
const hasOffscreen = !!globalThis.chrome?.offscreen;

// One offscreen document serves every store; stores running at once share its creation.
/** @type {Promise<void> | null} */
let offscreenReady = null;
function ensureOffscreen() {
  offscreenReady ??= (async () => {
    if (await chrome.offscreen.hasDocument()) return;
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["IFRAME_SCRIPTING"],
      justification: "request store flyers from a hidden frame on the store's site",
    });
  })().catch((e) => {
    offscreenReady = null;
    throw e;
  });
  return offscreenReady;
}

// `job` is "pcexpress" or "sobeys" (the fetcher offscreen.js runs), given `args`.
async function runHidden(origin, job, args) {
  // The sites' robots.txt says not to be framed (X-Frame-Options); drop that header for this
  // extension's own frame only (no tab), so the page loads in the offscreen document.
  await chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [1],
    addRules: [{
      id: 1,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "x-frame-options", operation: "remove" },
          { header: "content-security-policy", operation: "remove" },
        ],
      },
      condition: { urlFilter: "/robots.txt", requestDomains: HIDDEN_FRAME_HOSTS, resourceTypes: ["sub_frame"], tabIds: [chrome.tabs.TAB_ID_NONE] },
    }],
  });
  if (!hasOffscreen) return runJob({ origin, job, args });
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: "offscreen", origin, job, args });
  if (!res) throw new Error("reading the site failed");
  if (res.error) throw new Error(res.error);
  return res.result;
}

// The store found for each site is kept until the postal code moves to another area.
async function fetchApiStore(store, postal) {
  const area = await areaFor(postal);
  const storeChoice = (await getLocal("storeChoice")) ?? {};
  const known = storeChoice[store.id]?.fsa === area.fsa ? storeChoice[store.id].store : null;
  await setStatus({ store: store.name, message: known ? `reading ${known.name}` : `finding the store nearest ${postal}` });
  let shop, items;
  if (store.kind === "sobeys") {
    const site = SOBEYS_SITES[store.site];
    const { store: found, hits } = await runHidden(site.origin, "sobeys", [site.algoliaKey, area.point, placeWords(area.place.split(" (")[0]), known]);
    shop = found;
    items = parseSobeysHits(hits, undefined, site.origin);
  } else {
    const { store: found, tiles, nearestKm } = await runHidden(PCX_BANNERS[store.banner].origin, "pcexpress", [store.banner, area.point, known]);
    if (!found) throw skipped(`none within ${MAX_STORE_KM} km${nearestKm != null ? ` (nearest is ${nearestKm} km away)` : ""}, skipped`);
    shop = found;
    items = parsePcxTiles(tiles, PCX_BANNERS[store.banner].origin);
  }
  if (!known) await saveStoreChoice(store.id, { fsa: area.fsa, store: shop });
  if (!items.length) throw new Error(`no flyer items found for ${shop.name}`);
  return { rows: await saveRows(store, shop.name, items), name: `${store.name} (${shop.name})` };
}

// Farm Boy publishes no store coordinates, so data/farmboy-stores.json (built by
// scripts/farmboy-stores.mjs) holds each store's postal area, located like yours.
async function fetchFarmBoy(store, postal) {
  const area = await areaFor(postal);
  const storeChoice = (await getLocal("storeChoice")) ?? {};
  let shop = storeChoice[store.id]?.fsa === area.fsa ? storeChoice[store.id].store : null;
  const fsa = /** @type {NonNullable<typeof fsaTable>} */ (fsaTable); // areaFor loaded it
  const getText = async (url) => {
    const res = await politeFetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} from Farm Boy`);
    return res.text();
  };
  if (!shop) {
    await setStatus({ store: store.name, message: `finding the store nearest ${postal}` });
    // the menu and the store pages name a few stores differently ("Kanata (Terry Fox Drive)")
    const key = (n) => n.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z]/g, "");
    const table = Object.fromEntries(Object.entries(await (await fetch(chrome.runtime.getURL("data/farmboy-stores.json"))).json())
      .map(([name, fsa]) => [key(name), fsa]));
    const near = parseStoreMenu(await getText(storeMenuUrl()))
      .filter((s) => fsa[table[key(s.name)]])
      .map((s) => ({ ...s, km: distanceKm(area.point, /** @type {[number, number]} */ (fsa[table[key(s.name)]].slice(0, 2))) }))
      .sort((a, b) => a.km - b.km);
    if (!near.length || near[0].km > MAX_STORE_KM) throw skipped(`none within ${MAX_STORE_KM} km${near.length ? ` (nearest is ${Math.round(near[0].km)} km away)` : ""}, skipped`);
    shop = { id: near[0].name, name: `Farm Boy ${near[0].name}`, region: near[0].region };
    await pause(FARMBOY_DELAY_MS);
  }
  await setStatus({ store: store.name, message: `reading ${shop.name}` });
  const url = specialsUrl(shop.id, shop.region);
  const html = await getText(url);
  const endsAt = specialsEnd(html);
  const items = parseFarmBoyPage(html).map((i) => ({ ...i, url, endsAt }));
  if (storeChoice[store.id]?.store !== shop) await saveStoreChoice(store.id, { fsa: area.fsa, store: shop });
  if (!items.length) throw new Error(`no flyer items found for ${shop.name}`);
  return { rows: await saveRows(store, shop.name, items), name: `${store.name} (${shop.id})` };
}

// Walmart, from Flipp's app API (see lib/flipp.js): the weekly flyer for the postal area,
// then each item's details for its size, a few at a time. Details are cached by item id, so
// a second fetch of the same flyer asks only for what's missing. A 403 or 429 means Flipp
// wants fewer requests: stop at once, keep what's cached, and try again on the next update.
async function fetchFlipp(store, postal) {
  const area = await areaFor(postal);
  const getJson = async (url) => {
    const res = await politeFetch(url);
    if (res.status === 403 || res.status === 429) throw new Error(`Flipp answered HTTP ${res.status}; stopped, will try again next update`);
    if (!res.ok) throw new Error(`HTTP ${res.status} from Flipp`);
    return res.json();
  };
  await setStatus({ store: store.name, message: `finding the flyer for ${area.fsa}` });
  const flyer = pickFlyer((await getJson(flyersUrl(area.fsa))).flyers ?? [], store.merchant ?? store.name);
  if (!flyer) throw skipped(`no weekly flyer for ${area.fsa}, skipped`);
  const ids = flyerItemIds(await getJson(flyerUrl(flyer.id)));
  if (!ids.length) throw new Error("no items in the flyer");
  // only this flyer's items are kept, so the cache never outgrows one flyer
  const cached = (await getLocal("flippItems")) ?? {};
  /** @type {Record<string, import("./lib/types.js").Item | null>} */
  const details = Object.fromEntries(ids.filter((id) => id in cached).map((id) => [id, cached[id]]));
  const missing = ids.filter((id) => !(id in details));
  try {
    for (let i = 0; i < missing.length; i += FLIPP_AT_ONCE) {
      const batch = missing.slice(i, i + FLIPP_AT_ONCE);
      const got = await Promise.all(batch.map((id) => getJson(itemUrl(id))));
      batch.forEach((id, j) => { details[id] = parseFlippItem(got[j]?.item); });
      await setStatus({ store: store.name, message: `item ${Math.min(i + FLIPP_AT_ONCE, missing.length)} of ${missing.length}` });
      await pause(FLIPP_DELAY_MS);
    }
  } finally {
    await chrome.storage.local.set({ flippItems: details });
  }
  /** @type {import("./lib/types.js").Item[]} */
  const items = uniqueItems(ids.map((id) => details[id]).filter((i) => i != null));
  if (!items.length) throw new Error("no grocery items found in the flyer");
  return { rows: await saveRows(store, `Flipp flyer ${flyer.id}`, items), name: store.name };
}

// --- update -------------------------------------------------------------------------

let running = false;
const STORES_AT_ONCE = 3;

async function update(storeIds) {
  if (running) return;
  const settings = await getSettings();
  // every store's flyer depends on where you are, so nothing is fetched without a postal code
  if (!settings.postalCode) {
    await setStatus({ log: "no postal code: enter one in settings (the gear at the top), then update" });
    return;
  }
  // Firefox treats host permissions as optional; the app asks for them (see app.js)
  if (!(await chrome.permissions.contains({ origins: chrome.runtime.getManifest().host_permissions }))) {
    await setStatus({ log: "no access to the store sites: press Allow access at the top, then update" });
    return;
  }
  running = true;
  // Chrome stops an idle service worker after 30 s, and waiting on the offscreen document
  // doesn't count as activity, so touch an extension API now and then while an update runs.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  const here = province(settings.postalCode);
  const chosen = settings.stores.filter((s) => (storeIds ? storeIds.includes(s.id) : s.enabled));
  const elsewhere = chosen.filter((s) => s.provinces && !s.provinces.includes(here ?? ""));
  const stores = chosen.filter((s) => !elsewhere.includes(s));
  for (const s of elsewhere) await setStatus({ log: `${s.name}: no stores in ${here ?? "your province"}, skipped` });
  await setStatus({ running: true, message: "starting", active: {}, done: 0, total: stores.length, log: `update started: ${stores.map((s) => s.name).join(", ")}` });
  const one = async (store) => {
    await setStatus({ store: store.name, message: "starting" });
    try {
      const fetcher = { metro: fetchMetroSite, farmboy: fetchFarmBoy, flipp: fetchFlipp }[store.kind] ?? fetchApiStore;
      const { rows, name } = await fetcher(store, settings.postalCode);
      await setStatus({ log: `${name}: ${rows.length} items (${rows.filter((r) => r.flags.length).length} flagged)` });
    } catch (err) {
      const e = /** @type {Error & { skip?: boolean }} */ (err);
      await setStatus({ log: `${store.name}: ${e.skip ? "" : "FAILED "}${e.message}` });
    }
    await setStatus({ finished: store.name });
  };
  try {
    // Different sites, so a few at once; each site still sees one store's requests at a time.
    const queue = [...stores];
    const workers = Array.from({ length: Math.min(STORES_AT_ONCE, queue.length) }, async () => {
      for (let store; (store = queue.shift()); ) await one(store);
    });
    await Promise.all(workers);
  } finally {
    clearInterval(keepAlive);
    running = false;
    offscreenReady = null;
    if (hasOffscreen) chrome.offscreen.closeDocument().catch(() => {});
    await setStatus({ running: false, store: null, active: {}, message: "done", lastRun: new Date().toISOString() });
  }
}

// A fresh worker has no update in progress; clear a "running" status left by one that was stopped.
getSession("status").then((status) => {
  if (status?.running) setStatus({ running: false, store: null, message: "done", log: "update interrupted; press Update flyers again" });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "update") update(msg.storeIds);
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL("app.html") }));

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  // a new install opens the app, which asks for the postal code (and, in Firefox, site access)
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
  // keep the user's on/off choices and postal code; refresh store definitions
  const { stores, postalCode } = await getSettings();
  await chrome.storage.local.set({ settings: { stores, postalCode } });
  chrome.alarms.clear("weekly"); // the old every-7-days timer
  chrome.storage.local.remove("history"); // the old all-stores history, replaced by history:<store>
  // page text saved by the old "Capture this flyer", which had no parser
  chrome.storage.local.remove((await chrome.storage.local.getKeys()).filter((k) => k.startsWith("capture:")));
  scheduleRefresh();
});

// Flyers switch on Thursday mornings: refresh then, and when the browser starts, every
// enabled store whose data predates the latest switch (a missed alarm, a failed fetch).
// The alarm is one-shot and set again each time, so it stays at 6 a.m. across DST changes.
function scheduleRefresh() {
  chrome.alarms.create("flyers", { when: nextFlyerStart().getTime() });
  // and every morning, for sales that end mid-week
  const morning = new Date();
  morning.setHours(6, 30, 0, 0);
  if (morning < new Date()) morning.setDate(morning.getDate() + 1);
  chrome.alarms.create("daily", { when: morning.getTime(), periodInMinutes: 24 * 60 });
}

async function refreshStale() {
  const settings = await getSettings();
  if (!settings.postalCode) return; // the app asks for one
  const here = province(settings.postalCode) ?? "";
  const auto = settings.stores.filter((s) => s.enabled && (!s.provinces || s.provinces.includes(here)));
  const saved = await getLocals(auto.map((s) => /** @type {`rows:${string}`} */ (`rows:${s.id}`)));
  const today = localDay();
  const stale = auto.filter((s) => {
    const got = saved[`rows:${s.id}`];
    if (got?.format !== ROWS_FORMAT || isStale(got?.ingestedAt)) return true;
    // a sale ended since the last fetch (some end mid-week): fetch again, once a day at most
    return localDay(new Date(got.ingestedAt)) < today && got.rows.some((r) => hasEnded(r.endsAt, today));
  });
  if (stale.length) await update(stale.map((s) => s.id));
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "daily") return refreshStale();
  if (alarm.name !== "flyers") return;
  scheduleRefresh();
  await refreshStale();
});

// Once per browser session (storage.session empties when the browser closes): onStartup
// wakes the worker when the browser starts, and the call below covers a start it misses.
async function checkOncePerSession() {
  const staleChecked = await getSession("staleChecked");
  if (staleChecked) return;
  await chrome.storage.session.set({ staleChecked: true });
  if (!(await chrome.alarms.get("flyers")) || !(await chrome.alarms.get("daily"))) scheduleRefresh();
  await refreshStale();
}
chrome.runtime.onStartup.addListener(checkOncePerSession);
checkOncePerSession();

// Service worker: fetches each store's flyer on a schedule and keeps it in
// chrome.storage.local.

import { buildRows, flyerJustSwitched, flyerNotOut, flyerWeek, lastWeekCount, pricedCount, pruneHistory } from "./lib/catalog.js";
import { SITES, lastPage, pageUrl, parsePage } from "./lib/metro.js";
import { MAX_STORE_KM, distanceKm, locate, placeWords, province } from "./lib/geo.js";
import { FARMBOY_DELAY_MS, FARMBOY_ORIGIN, parseFarmBoyPage, parseStoreMenu, specialsEnd, specialsUrl, storeMenuUrl } from "./lib/farmboy.js";
import { flyerWeekEnd, hasEnded, isStale, lastFlyerStart, localDay, nextFlyerStart } from "./lib/schedule.js";
import { PCX_BANNERS, parsePcxTiles } from "./lib/pcexpress.js";
import { SOBEYS_SITES, parseSobeysHits } from "./lib/sobeys.js";
import { getLocal, getLocals, getSession, getSettings, packaged } from "./lib/storage.js";
import { migration } from "./lib/sync.js";
import { FLIPP_API, FLIPP_AT_ONCE, FLIPP_DELAY_MS, flyerItemIds, flyerUrl, flyersUrl, itemUrl, parseFlippItem, pickFlyer, uniqueItems } from "./lib/flipp.js";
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

/**
 * A change to the status: `log` adds a line, `store` and `message` set what that store is doing
 * now, `finished` marks a store done.
 * @param {Omit<Status, "log"> & { log?: string, store?: string, message?: string, finished?: string }} patch
 */
function setStatus(patch) {
  const { log, store, message, finished, ...rest } = patch;
  return statusLock(async () => {
    const status = (await getSession("status")) ?? {};
    /** @type {Status} */
    const next = { ...status, ...rest };
    if (log) next.log = [...(status.log ?? []), log].slice(-30);
    // stores run a few at once: keep each one's latest message until it finishes
    if (store && message) next.active = { ...next.active, [store]: message };
    if (finished) {
      next.active = { ...next.active };
      delete next.active[finished];
      next.done = (status.done ?? 0) + 1;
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

// An hour between tries when a store's new flyer isn't out yet (see flyerNotOut).
const RETRY_MINUTES = 60;

// `fallback`: a smaller flyer from elsewhere (Flipp for a Loblaw banner), saved even when it's
// under half of last week's; the store is fetched again while that's so (see refreshStale).
function saveRows(store, source, items, { fallback = false } = {}) {
  // each store's price history is its own entry, so saving one store doesn't rewrite the rest
  const key = /** @type {`history:${string}`} */ (`history:${store.id}`);
  return historyLock(async () => {
    const history = (await getLocal(key)) ?? {};
    const week = flyerWeek(lastFlyerStart());
    // a near-empty flyer early in the week: keep what's saved and try again later
    if (!fallback && flyerNotOut(items.length, history, week, { priced: pricedCount(items) })) {
      const last = lastWeekCount(history, week);
      throw Object.assign(new Error(`${items.length} items${last ? ` (last week had ${last})` : ""}: the new flyer isn't out yet; ${last ? "kept the earlier one, " : ""}trying again in ${RETRY_MINUTES} minutes`), { skip: true, retry: true });
    }
    if (!items.length) throw new Error(`no flyer items found for ${source}`);
    const rows = buildRows(store.name, items, history, week);
    await chrome.storage.local.set({
      [key]: pruneHistory(history, week),
      [`rows:${store.id}`]: { store: store.name, source, ingestedAt: new Date().toISOString(), format: ROWS_FORMAT, rows },
    });
    // the app reloads on this small key, rather than watching the large rows and history
    await chrome.storage.session.set({ rowsSaved: Date.now() });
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

async function areaFor(postal) {
  if (!postal) throw skipped("needs a postal code (settings, the gear at the top), skipped");
  const area = locate(postal, await packaged("data/fsa.json"));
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

// The sites' robots.txt says not to be framed (X-Frame-Options); drop that header for this
// extension's own frame only (no tab), so the page loads in the offscreen document. Set once
// per update, and removed when it ends.
const FRAME_RULE = 1;
/** @type {Promise<void> | null} */
let frameRuleReady = null;
function ensureFrameRule() {
  frameRuleReady ??= chrome.declarativeNetRequest.updateSessionRules({
    removeRuleIds: [FRAME_RULE],
    addRules: [{
      id: FRAME_RULE,
      action: {
        type: "modifyHeaders",
        responseHeaders: [
          { header: "x-frame-options", operation: "remove" },
          { header: "content-security-policy", operation: "remove" },
        ],
      },
      // `|` anchors the end: robots.txt itself, not a URL that merely contains it
      condition: { urlFilter: "/robots.txt|", requestDomains: HIDDEN_FRAME_HOSTS, resourceTypes: ["sub_frame"], tabIds: [chrome.tabs.TAB_ID_NONE] },
    }],
  }).catch((e) => {
    frameRuleReady = null;
    throw e;
  });
  return frameRuleReady;
}

// `job` is "pcexpress" or "sobeys" (the fetcher offscreen.js runs), given `args`.
async function runHidden(origin, job, args) {
  await ensureFrameRule();
  if (!hasOffscreen) return runJob({ origin, job, args });
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: "offscreen", origin, job, args });
  if (!res) throw new Error("reading the site failed");
  if (res.error) throw new Error(res.error);
  return res.result;
}

// A chain with no store near an area is checked again after this long (a store may open).
const NONE_NEARBY_DAYS = 30;

/** The error for a chain with no store within MAX_STORE_KM. @param {number | null | undefined} nearestKm */
const noneNearby = (nearestKm) => skipped(`none within ${MAX_STORE_KM} km${nearestKm != null ? ` (nearest is ${nearestKm} km away)` : ""}, skipped`);

/**
 * The store chosen earlier for this postal area: `{ store }`, `{ store: null }` when the chain
 * had none nearby (so finding that out, which can take a hundred requests, isn't repeated), or
 * null when it needs finding.
 * @param {Record<string, import("./lib/storage.js").StoreChoice>} storeChoice @param {string} id @param {string} fsa
 */
function choiceFor(storeChoice, id, fsa) {
  const c = storeChoice[id];
  if (c?.fsa !== fsa) return null;
  if (!c.store && Date.now() - (c.checkedAt ?? 0) > NONE_NEARBY_DAYS * 864e5) return null;
  return c;
}

// The store found for each site is kept until the postal code moves to another area.
async function fetchApiStore(store, postal) {
  const area = await areaFor(postal);
  const choice = choiceFor((await getLocal("storeChoice")) ?? {}, store.id, area.fsa);
  if (choice && !choice.store) throw noneNearby(choice.nearestKm);
  const known = choice?.store ?? null;
  await setStatus({ store: store.name, message: known ? `reading ${known.name}` : `finding the store nearest ${postal}` });
  if (store.kind === "pcexpress") return fetchPcx(store, area, known);
  const { origin, algoliaKey } = SOBEYS_SITES[store.site];
  const got = await runHidden(origin, "sobeys", [algoliaKey, area.point, placeWords(area.place.split(" (")[0]), known]);
  if (!got.store) {
    await saveStoreChoice(store.id, { fsa: area.fsa, store: null, nearestKm: got.nearestKm, checkedAt: Date.now() });
    throw noneNearby(got.nearestKm);
  }
  const shop = got.store;
  if (!known) await saveStoreChoice(store.id, { fsa: area.fsa, store: shop });
  return { rows: await saveRows(store, shop.name, parseSobeysHits(got.hits, undefined, origin)), name: `${store.name} (${shop.name})` };
}

// A Loblaw banner from PC Express, or from Flipp when PC Express fails or has no flyer (No
// Frills and Loblaws had none all week on 2026-12-10). Flipp has only the printed flyer, for the
// postal area rather than the store, so early in the week PC Express is tried again hourly.
async function fetchPcx(store, area, known) {
  const { origin, flipp } = PCX_BANNERS[store.banner];
  /** @type {string} */
  let why;
  try {
    const got = await runHidden(origin, "pcexpress", [store.banner, area.point, known]);
    if (!got.store) {
      await saveStoreChoice(store.id, { fsa: area.fsa, store: null, nearestKm: got.nearestKm, checkedAt: Date.now() });
      throw noneNearby(got.nearestKm);
    }
    if (!known) await saveStoreChoice(store.id, { fsa: area.fsa, store: got.store });
    const items = parsePcxTiles(got.tiles, origin);
    if (items.length) return { rows: await saveRows(store, got.store.name, items), name: `${store.name} (${got.store.name})` };
    why = "PC Express has no flyer items";
  } catch (err) {
    const e = /** @type {Error & { skip?: boolean, retry?: boolean }} */ (err);
    if (e.skip && !e.retry) throw e; // no store nearby
    why = `PC Express: ${e.message}`;
  }
  await setStatus({ store: store.name, message: `${why}; reading Flipp` });
  try {
    const { flyer, items } = await readFlipp(store, area, flipp);
    const rows = await saveRows(store, `Flipp flyer ${flyer.id}`, items, { fallback: true });
    return { rows, name: `${store.name} (${area.fsa} flyer from Flipp; ${why})`, retry: flyerJustSwitched() };
  } catch (err) {
    throw Object.assign(new Error(`${why}; Flipp: ${/** @type {Error} */ (err).message}`), { retry: flyerJustSwitched() });
  }
}

// Farm Boy publishes no store coordinates, so data/farmboy-stores.json (built by
// scripts/farmboy-stores.mjs) holds each store's postal area, located like yours.
async function fetchFarmBoy(store, postal) {
  const area = await areaFor(postal);
  const choice = choiceFor((await getLocal("storeChoice")) ?? {}, store.id, area.fsa);
  if (choice && !choice.store) throw noneNearby(choice.nearestKm);
  let shop = choice?.store ?? null;
  const getText = async (url) => {
    const res = await politeFetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} from Farm Boy`);
    return res.text();
  };
  if (!shop) {
    await setStatus({ store: store.name, message: `finding the store nearest ${postal}` });
    // the menu and the store pages name a few stores differently ("Kanata (Terry Fox Drive)")
    const key = (n) => n.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z]/g, "");
    const fsa = await packaged("data/fsa.json");
    const table = Object.fromEntries(Object.entries(await packaged("data/farmboy-stores.json")).map(([name, area]) => [key(name), area]));
    const near = parseStoreMenu(await getText(storeMenuUrl()))
      .filter((s) => fsa[table[key(s.name)]])
      .map((s) => ({ ...s, km: distanceKm(area.point, /** @type {[number, number]} */ (fsa[table[key(s.name)]].slice(0, 2))) }))
      .sort((a, b) => a.km - b.km);
    if (!near.length || near[0].km > MAX_STORE_KM) {
      const nearestKm = near.length ? Math.round(near[0].km) : null;
      await saveStoreChoice(store.id, { fsa: area.fsa, store: null, nearestKm, checkedAt: Date.now() });
      throw noneNearby(nearestKm);
    }
    shop = { id: near[0].name, name: `Farm Boy ${near[0].name}`, region: near[0].region };
    await pause(FARMBOY_DELAY_MS);
  }
  await setStatus({ store: store.name, message: `reading ${shop.name}` });
  const url = specialsUrl(shop.id, shop.region);
  const html = await getText(url);
  const endsAt = specialsEnd(html);
  const items = parseFarmBoyPage(html).map((i) => ({ ...i, url, endsAt }));
  if (choice?.store !== shop) await saveStoreChoice(store.id, { fsa: area.fsa, store: shop });
  return { rows: await saveRows(store, shop.name, items), name: `${store.name} (${shop.id})` };
}

// Walmart, Shoppers Drug Mart and Giant Tiger, from Flipp's app API (see lib/flipp.js).
async function fetchFlipp(store, postal) {
  const area = await areaFor(postal);
  const { flyer, items } = await readFlipp(store, area, store.merchant ?? store.name);
  return { rows: await saveRows(store, `Flipp flyer ${flyer.id}`, items), name: store.name };
}

// The merchant's weekly flyer for the postal area, then each item's details for its size, a
// few at a time. Details are cached by item id, per store, so a second fetch of the same flyer
// asks only for what's missing. A 403 or 429 means Flipp wants fewer requests: stop at once,
// keep what's cached, and try again on the next update.
async function readFlipp(store, area, merchant) {
  const getJson = async (url) => {
    const res = await politeFetch(url);
    if (res.status === 403 || res.status === 429) throw new Error(`Flipp answered HTTP ${res.status}; stopped, will try again next update`);
    if (!res.ok) throw new Error(`HTTP ${res.status} from Flipp`);
    return res.json();
  };
  await setStatus({ store: store.name, message: `finding the flyer for ${area.fsa}` });
  const flyer = pickFlyer((await getJson(flyersUrl(area.fsa))).flyers ?? [], merchant);
  if (!flyer) throw skipped(`no weekly flyer for ${area.fsa}, skipped`);
  const ids = flyerItemIds(await getJson(flyerUrl(flyer.id)));
  if (!ids.length) throw new Error("no items in the flyer");
  // only this flyer's items are kept, so the cache never outgrows one flyer
  const cacheKey = /** @type {const} */ (`flippItems:${store.id}`);
  const cached = (await getLocal(cacheKey)) ?? {};
  await chrome.storage.local.remove("flippItems"); // 0.2.0 kept one cache, for Walmart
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
    await chrome.storage.local.set({ [cacheKey]: details });
  }
  /** @type {import("./lib/types.js").Item[]} */
  const items = uniqueItems(ids.map((id) => details[id]).filter((i) => i != null));
  if (!items.length) throw new Error("no grocery items found in the flyer");
  return { flyer, items };
}

// --- update -------------------------------------------------------------------------

let running = false;
const STORES_AT_ONCE = 3;

/** The site a store's flyer is read from: what it needs host access to. @param {Store} store */
function storeOrigin(store) {
  if (store.kind === "metro") return SITES[store.site ?? ""];
  if (store.kind === "pcexpress") return PCX_BANNERS[store.banner ?? ""].origin;
  if (store.kind === "sobeys") return SOBEYS_SITES[store.site ?? ""].origin;
  if (store.kind === "farmboy") return FARMBOY_ORIGIN;
  return new URL(FLIPP_API).origin;
}

// Claimed before anything is awaited, so two calls at once (the browser starting, an alarm and
// a click) can't both start an update.
async function update(storeIds) {
  if (running) return;
  running = true;
  try {
    await updateStores(storeIds);
  } finally {
    running = false;
  }
}

async function updateStores(storeIds) {
  const settings = await getSettings();
  // every store's flyer depends on where you are, so nothing is fetched without a postal code
  if (!settings.postalCode) {
    await setStatus({ log: "no postal code: enter one in settings (the gear at the top), then update" });
    return;
  }
  const here = province(settings.postalCode);
  const chosen = settings.stores.filter((s) => (storeIds ? storeIds.includes(s.id) : s.enabled));
  const elsewhere = chosen.filter((s) => s.provinces && !s.provinces.includes(here ?? ""));
  for (const s of elsewhere) await setStatus({ log: `${s.name}: no stores in ${here ?? "your province"}, skipped` });
  // Firefox treats host permissions as optional, and an update that adds a site may not have
  // it yet: skip just the stores without access (the app asks for it; see app.js)
  const nearby = chosen.filter((s) => !elsewhere.includes(s));
  const access = await Promise.all(nearby.map((s) => chrome.permissions.contains({ origins: [`${storeOrigin(s)}/*`] })));
  const stores = nearby.filter((_, i) => access[i]);
  const blocked = nearby.filter((_, i) => !access[i]);
  if (blocked.length) await setStatus({ log: `no access to ${blocked.map((s) => s.name).join(", ")}: press Allow access at the top, then update` });
  if (!stores.length) return;
  // Chrome stops an idle service worker after 30 s, and waiting on the offscreen document
  // doesn't count as activity, so touch an extension API now and then while an update runs.
  const keepAlive = setInterval(() => chrome.runtime.getPlatformInfo(), 20000);
  await setStatus({ running: true, active: {}, done: 0, total: stores.length, log: `update started: ${stores.map((s) => s.name).join(", ")}` });
  let retry = false;
  const one = async (store) => {
    await setStatus({ store: store.name, message: "starting" });
    try {
      const fetcher = { metro: fetchMetroSite, farmboy: fetchFarmBoy, flipp: fetchFlipp }[store.kind] ?? fetchApiStore;
      const { rows, name, retry: again } = await fetcher(store, settings.postalCode);
      if (again) retry = true;
      await setStatus({ log: `${name}: ${rows.length} items (${rows.filter((r) => r.flags.length).length} flagged)` });
    } catch (err) {
      const e = /** @type {Error & { skip?: boolean, retry?: boolean }} */ (err);
      if (e.retry) retry = true;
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
    if (retry) chrome.alarms.create("retry", { delayInMinutes: RETRY_MINUTES });
    // closed before the next update can start, so it never finds a document that's going away
    offscreenReady = null;
    if (hasOffscreen) await chrome.offscreen.closeDocument().catch(() => {});
    if (frameRuleReady) {
      frameRuleReady = null;
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [FRAME_RULE] }).catch(() => {});
    }
    await setStatus({ running: false, active: {} });
  }
}

// A fresh worker has no update in progress; clear a "running" status left by one that was stopped.
getSession("status").then((status) => {
  if (status?.running) setStatus({ running: false, active: {}, log: "update interrupted; press Update flyers again" });
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "update") update(msg.storeIds);
});

chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: chrome.runtime.getURL("app.html") }));

chrome.runtime.onInstalled.addListener(({ reason }) => {
  // a new install opens the app, which asks for the postal code (and, in Firefox, site access)
  if (reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("app.html") });
  scheduleRefresh();
});

// Settings and the list moved from local storage to sync (see lib/sync.js). Checked each time
// the worker starts, not only on update, so a move that failed is tried again; with nothing
// local left it does nothing. Only what's here is written: a new computer with nothing local
// writes nothing, and gets its choices and list from sync when they arrive. If sync refuses
// (the list is over its quota), the local copy stays, and settings are read from it meanwhile.
async function moveToSync() {
  const local = await getLocals(["settings", "list"]);
  if (!local.settings && !local.list) return;
  try {
    const set = migration(local, await chrome.storage.sync.get(null));
    if (Object.keys(set).length) await chrome.storage.sync.set(set);
    await chrome.storage.local.remove(["settings", "list"]);
  } catch (err) {
    await setStatus({ log: `couldn't move settings and list to sync: ${/** @type {Error} */ (err).message}` });
  }
}
moveToSync();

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
  // price histories are large and only matter in the first days of the flyer week
  const early = flyerJustSwitched();
  /** @type {(`rows:${string}` | `history:${string}`)[]} */
  const keys = auto.flatMap((s) => /** @type {const} */ ([`rows:${s.id}`, `history:${s.id}`]).slice(0, early ? 2 : 1));
  const saved = await getLocals(keys);
  const today = localDay();
  const week = flyerWeek(lastFlyerStart());
  const stale = auto.filter((s) => {
    const got = saved[`rows:${s.id}`];
    if (got?.format !== ROWS_FORMAT || isStale(got?.ingestedAt)) return true;
    // this week's fetch came back near-empty (saved before that was checked, or a store moved)
    if (early && flyerNotOut(got.rows.length, saved[`history:${s.id}`] ?? {}, week, { priced: pricedCount(got.rows) })) return true;
    // a sale ended since the last fetch (some end mid-week): fetch again, once a day at most
    return localDay(new Date(got.ingestedAt)) < today && got.rows.some((r) => hasEnded(r.endsAt, today));
  });
  if (stale.length) await update(stale.map((s) => s.id));
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === "daily" || alarm.name === "retry") return refreshStale();
  if (alarm.name !== "flyers") return;
  scheduleRefresh();
  await refreshStale();
});

// Once per browser session (storage.session empties when the browser closes): onStartup
// wakes the worker when the browser starts, and the call below covers a start it misses.
// The top-level call and onStartup both run when the browser starts; they share one check.
/** @type {Promise<void> | null} */
let sessionCheck = null;
function checkOncePerSession() {
  sessionCheck ??= (async () => {
    if (await getSession("staleChecked")) return;
    await chrome.storage.session.set({ staleChecked: true });
    if (!(await chrome.alarms.get("flyers")) || !(await chrome.alarms.get("daily"))) scheduleRefresh();
    await refreshStale();
  })();
  return sessionCheck;
}
chrome.runtime.onStartup.addListener(checkOncePerSession);
checkOncePerSession();

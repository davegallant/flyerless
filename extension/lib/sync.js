// What goes in chrome.storage.sync, so it follows the user to every computer signed in to the
// browser's sync: the postal code, each store's on/off choice (`prefs`) and the grocery list,
// one key per item (`li:<hash>`). Sync settles conflicts per key, last write wins, so ticking
// an item on one computer while adding another elsewhere keeps both changes. Flyers and price
// history are too big for sync's 100 KB and stay local. No browser APIs here; the reads and
// writes are in storage.js. Design: docs/plans/sync/README.md.

import { STORES } from "./stores.js";

/** @typedef {import("./types.js").Settings} Settings */
/** @typedef {import("./types.js").ListEntry} ListEntry */

/**
 * The user's choices: store definitions come from the code.
 * @typedef {{ postalCode?: string, enabled?: Record<string, boolean> }} Prefs
 */

export const LIST_PREFIX = "li:";

/** Settings from the saved choices; stores not chosen either way keep their default. */
export function settingsFrom(/** @type {Prefs | undefined} */ prefs, stores = STORES) {
  const enabled = prefs?.enabled ?? {};
  /** @type {Settings} */
  const settings = { stores: stores.map((s) => ({ ...s, enabled: enabled[s.id] ?? s.enabled })) };
  if (prefs?.postalCode) settings.postalCode = prefs.postalCode;
  return settings;
}

/** The choices to save from settings. */
export function prefsFrom(/** @type {Partial<Settings>} */ settings) {
  /** @type {Prefs} */
  const prefs = { enabled: Object.fromEntries((settings.stores ?? []).map((s) => [s.id, s.enabled])) };
  if (settings.postalCode) prefs.postalCode = settings.postalCode;
  return prefs;
}

/** A list entry's sync key: a short hash of its id (FNV-1a), since ids run long. */
export function listKey(/** @type {string} */ id) {
  let h = 0x811c9dc5;
  for (const c of id) h = Math.imul(h ^ /** @type {number} */ (c.codePointAt(0)), 0x01000193) >>> 0;
  return LIST_PREFIX + h.toString(36);
}

/** The list from everything in sync, in the order it was clipped. */
export function listFromSync(/** @type {Record<string, any>} */ all) {
  return /** @type {ListEntry[]} */ (Object.entries(all).filter(([k]) => k.startsWith(LIST_PREFIX)).map(([, v]) => v))
    .sort((a, b) => a.addedAt - b.addedAt);
}

/** The keys to set and remove to turn the list `before` into `after`: only what changed. */
export function listWrites(/** @type {ListEntry[]} */ before, /** @type {ListEntry[]} */ after) {
  const was = new Map(before.map((e) => [e.id, JSON.stringify(e)]));
  /** @type {Record<string, ListEntry>} */
  const set = {};
  for (const e of after) if (was.get(e.id) !== JSON.stringify(e)) set[listKey(e.id)] = e;
  const kept = new Set(after.map((e) => e.id));
  const remove = before.filter((e) => !kept.has(e.id)).map((e) => listKey(e.id));
  return { set, remove };
}

/**
 * What to write to sync when moving settings and the list there from local storage, where
 * 0.1.0 kept them. Choices already in sync, from another computer, win; list items are
 * merged in, so nothing is lost.
 * @param {{ settings?: Settings, list?: ListEntry[] }} local
 * @param {Record<string, any>} sync
 */
export function migration(local, sync) {
  /** @type {Record<string, any>} */
  const set = {};
  if (!sync.prefs && local.settings) set.prefs = prefsFrom(local.settings);
  const have = new Set(listFromSync(sync).map((e) => e.id));
  for (const e of local.list ?? []) if (!have.has(e.id)) set[listKey(e.id)] = e;
  return set;
}

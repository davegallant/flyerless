// Typed reads from chrome.storage: what each key holds. chrome.storage itself types every
// value as unknown. Settings and the grocery list are in sync storage (see sync.js).

import { listFromSync, listWrites, prefsFrom, settingsFrom } from "./sync.js";

/** @typedef {import("./types.js").Settings} Settings */
/** @typedef {import("./types.js").SavedRows} SavedRows */
/** @typedef {import("./types.js").ListEntry} ListEntry */
/** @typedef {import("./types.js").Status} Status */

/**
 * The store found near the postal code, kept until the code moves to another area. `store` is
 * null when the chain had none within MAX_STORE_KM (`nearestKm` away, found at `checkedAt`).
 * @typedef {{
 *   fsa: string,
 *   store: { id: string, name: string, region?: string } | null,
 *   nearestKm?: number | null,
 *   checkedAt?: number,
 * }} StoreChoice
 */

/**
 * chrome.storage.local, by key. `settings` and `list` are where 0.1.0 kept the settings and
 * list, read once to move them to sync.
 * @typedef {{
 *   settings: Settings,
 *   storeChoice: Record<string, StoreChoice>,
 *   [flippItems: `flippItems:${string}`]: Record<string, import("./types.js").Item | null>,
 *   list: ListEntry[],
 *   [rows: `rows:${string}`]: SavedRows,
 *   [history: `history:${string}`]: Record<string, { w: number, p: number[] }>,
 * }} Local
 */

/**
 * chrome.storage.session, by key.
 * `rowsSaved` is when the worker last saved a store's rows, which the app reloads on.
 * @typedef {{ status: Status, staleChecked: boolean, rowsSaved: number }} Session
 */

/**
 * @template {keyof Local} K
 * @param {K} key
 * @returns {Promise<Local[K] | undefined>}
 */
export async function getLocal(key) {
  return /** @type {any} */ (await chrome.storage.local.get(key))[key];
}

/**
 * @template {keyof Local} K
 * @param {K[]} keys
 * @returns {Promise<Partial<Pick<Local, K>>>}
 */
export async function getLocals(keys) {
  return /** @type {any} */ (await chrome.storage.local.get(keys));
}

/**
 * @template {keyof Session} K
 * @param {K} key
 * @returns {Promise<Session[K] | undefined>}
 */
export async function getSession(key) {
  return /** @type {any} */ (await chrome.storage.session.get(key))[key];
}

/** @type {Map<string, Promise<any>>} */
const files = new Map();
/**
 * A JSON file shipped with the extension ("data/fsa.json"), read once per page or worker.
 * @param {string} path
 */
export function packaged(path) {
  if (!files.has(path)) files.set(path, fetch(chrome.runtime.getURL(path)).then((r) => r.json()));
  return /** @type {Promise<any>} */ (files.get(path));
}

/** The settings: the store definitions with the user's choices from sync. */
export async function getSettings() {
  const { prefs } = await chrome.storage.sync.get("prefs");
  if (prefs) return settingsFrom(/** @type {import("./sync.js").Prefs} */ (prefs));
  // not moved to sync yet (onInstalled does it)
  const old = await getLocal("settings");
  return settingsFrom(old ? prefsFrom(old) : undefined);
}

/** Saves a change to the settings. */
export async function saveSettings(/** @type {(s: Settings) => void} */ change) {
  const settings = await getSettings();
  change(settings);
  await chrome.storage.sync.set({ prefs: prefsFrom(settings) });
}

/** The grocery list, in the order it was clipped. */
export async function getList() {
  return listFromSync(await chrome.storage.sync.get(null));
}

/** Saves the list `after`, writing only the items that differ from `before`. */
export async function saveList(/** @type {ListEntry[]} */ before, /** @type {ListEntry[]} */ after) {
  const { set, remove } = listWrites(before, after);
  if (remove.length) await chrome.storage.sync.remove(remove);
  if (Object.keys(set).length) await chrome.storage.sync.set(set);
}

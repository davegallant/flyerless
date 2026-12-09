// Typed reads from chrome.storage: what each key holds. chrome.storage itself types every
// value as unknown.

/** @typedef {import("./types.js").Settings} Settings */
/** @typedef {import("./types.js").SavedRows} SavedRows */
/** @typedef {import("./types.js").ListEntry} ListEntry */
/** @typedef {import("./types.js").Status} Status */

/**
 * The store found near the postal code, kept until the code moves to another area.
 * @typedef {{ fsa: string, store: { id: string, name: string, region?: string } }} StoreChoice
 */

/**
 * chrome.storage.local, by key.
 * @typedef {{
 *   settings: Settings,
 *   storeChoice: Record<string, StoreChoice>,
 *   flippItems: Record<string, import("./types.js").Item | null>,
 *   list: ListEntry[],
 *   [rows: `rows:${string}`]: SavedRows,
 *   [history: `history:${string}`]: Record<string, { w: number, p: number[] }>,
 * }} Local
 */

/**
 * chrome.storage.session, by key.
 * @typedef {{ status: Status, staleChecked: boolean }} Session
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

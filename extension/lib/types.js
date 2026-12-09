// Shared shapes, for type checking only (`npm run typecheck`, part of `just test`). Import
// them in JSDoc: /** @type {import("./types.js").Row} */. Nothing here runs.

/**
 * An item as a store's parser reads it.
 * @typedef {object} Item
 * @property {string} name
 * @property {string | null} brand
 * @property {number} price the price you pay: the sale price, per item for multi-buys, or per kg when sold by weight
 * @property {number | null} regularPrice the price without the sale, when there is one
 * @property {string | null} size "500 g", "2 x 375 mL", "12 ea", or "/kg" when sold by weight
 * @property {string | null} [url] the product's page on the store's site
 * @property {string} [offer] "2 for $8.00", "limit 4", "100 Scene+ points"
 * @property {string | null} [endsAt] the last day of the price, as a local "YYYY-MM-DD"
 */

/**
 * An item as saved and shown: with its store, unit price and price checks.
 * @typedef {Item & {
 *   store: string,
 *   unitPrice: number | null,
 *   unitLabel: string | null,
 *   pctOff: number | null,
 *   flags: string[],
 * }} Row
 */

/**
 * One store's latest fetch, saved as `rows:<store id>`.
 * @typedef {object} SavedRows
 * @property {string} store
 * @property {string} source where the rows came from: the site, or the store's name there
 * @property {string} ingestedAt ISO time
 * @property {number} format ROWS_FORMAT when saved
 * @property {Row[]} rows
 */

/**
 * A store in settings.
 * @typedef {object} Store
 * @property {string} id
 * @property {string} name
 * @property {"metro" | "pcexpress" | "sobeys" | "farmboy" | "flipp"} kind
 * @property {boolean} enabled
 * @property {string} [site] metro, foodbasics or superc
 * @property {string} [banner] the PC Express banner, or the Sobeys site
 * @property {string} [merchant] the merchant's name in Flipp's flyer list
 * @property {string[]} [provinces] where the chain has stores, for chains whose flyer isn't
 *   picked by distance ("ON", "QC"); skipped for postal codes elsewhere
 */

/**
 * @typedef {object} Settings
 * @property {Store[]} stores
 * @property {string} [postalCode]
 */

/**
 * An item on the grocery list: a copy of its row when clipped.
 * @typedef {Partial<Row> & { id: string, store: string, name: string, addedAt: number, done: boolean }} ListEntry
 */

/**
 * The update status, in storage.session.
 * @typedef {object} Status
 * @property {boolean} [running]
 * @property {string | null} [store]
 * @property {string} [message]
 * @property {string[]} [log]
 * @property {Record<string, string>} [active] each running store's latest message
 * @property {number} [done]
 * @property {number} [total]
 * @property {string} [lastRun]
 * @property {number} [at]
 */

export {};

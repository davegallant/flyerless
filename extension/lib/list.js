// The grocery list: items clipped from the flyers. Each entry is a copy of the row when it
// was clipped, so it stays readable after the flyer ends; while the item is still in this
// week's flyers, the current row's price is shown instead. No browser APIs here.

import { itemKey } from "./catalog.js";

const KEEP = ["store", "brand", "name", "size", "price", "regularPrice", "unitPrice", "unitLabel", "url", "offer", "endsAt"];

/** The id of a row on the list: the same item at the same store. */
export const listId = (row) => `${row.store}|${itemKey(row)}`;

/** The list with `row` added, or removed if it's already there. */
export function toggle(list, row, now = Date.now()) {
  const id = listId(row);
  if (list.some((e) => e.id === id)) return list.filter((e) => e.id !== id);
  const entry = { id, addedAt: now, done: false };
  for (const k of KEEP) if (row[k] != null) entry[k] = row[k];
  return [...list, entry];
}

/**
 * The list by store (stores A to Z, items in the order clipped), each item with the current
 * flyer's row when there is one (`ended` when not), and the total of the items not yet ticked
 * off, per store and overall; items sold by weight aren't in the totals, only counted.
 */
const byListId = new WeakMap();
export function groupList(list, rows) {
  // rows only change when flyers are fetched, so index them once per array
  let current = byListId.get(rows);
  if (!current) byListId.set(rows, (current = new Map(rows.map((r) => [listId(r), r]))));
  const stores = new Map();
  for (const e of list) {
    const row = current.get(e.id);
    const it = { ...e, ...(row ? Object.fromEntries(KEEP.filter((k) => row[k] != null).map((k) => [k, row[k]])) : {}), ended: !row };
    if (!stores.has(e.store)) stores.set(e.store, []);
    stores.get(e.store).push(it);
  }
  // items sold by weight ("$4.39/kg") cost what they weigh, so they're counted, not added
  const left = (items) => items.filter((i) => !i.done);
  const byWeight = (i) => i.size?.startsWith("/");
  const groups = [...stores].sort(([a], [b]) => a.localeCompare(b)).map(([store, items]) => ({
    store, items,
    total: round(left(items).filter((i) => !byWeight(i)).reduce((s, i) => s + (i.price ?? 0), 0)),
    byWeight: left(items).filter(byWeight).length,
  }));
  return { groups, total: round(groups.reduce((s, g) => s + g.total, 0)), byWeight: groups.reduce((n, g) => n + g.byWeight, 0) };
}

const round = (n) => Math.round(n * 100) / 100;

/** The list as plain text, to paste into a note or message, each item's link on the line
 *  under it. Ticked-off items are left out. */
export function listText({ groups }) {
  const out = [];
  for (const g of groups) {
    const items = g.items.filter((i) => !i.done);
    if (!items.length) continue;
    out.push(`${g.store}`);
    for (const i of items) {
      const byWeight = i.size?.startsWith("/"); // "$4.39/kg"
      const size = i.size && !byWeight ? ` (${i.size})` : "";
      const price = i.price != null ? ` $${i.price.toFixed(2)}${byWeight ? i.size : ""}` : "";
      out.push(`- ${i.brand ? `${i.brand} ` : ""}${i.name}${size}${price}${i.offer ? `, ${i.offer}` : ""}`);
      if (i.url) out.push(`  ${i.url}`); // its own line, so apps make it a link
    }
    out.push("");
  }
  return out.join("\n").trim();
}

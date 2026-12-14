import { byUnitPrice, deals, headStats, isBestMatch, search } from "./lib/catalog.js";
import { groupList, listId, listText, toggle } from "./lib/list.js";
import { formatPostal, postalProblem, province } from "./lib/geo.js";
import { endLabel, hasEnded, localDay, notStarted } from "./lib/schedule.js";
import { getList, getSession, getSettings, packaged, saveList, saveSettings } from "./lib/storage.js";
import { LIST_PREFIX } from "./lib/sync.js";

/** @typedef {import("./lib/types.js").Row} Row */
/** @typedef {import("./lib/types.js").ListEntry} ListEntry */
/** @typedef {import("./lib/types.js").Settings} Settings */

/** @type {(id: string) => any} DOM lookups; the ids are all in app.html */
const $ = (id) => document.getElementById(id);
/**
 * @type {{
 *   rows: Row[], q: string, mode: "deals" | "search", sort: "unit" | "store" | "price" | null, dir: "asc" | "desc",
 *   hidden: Set<string>, list: ListEntry[], listIds: Set<string>, shown: Row[],
 *   settings?: Settings, today?: string,
 *   grouped?: ReturnType<typeof groupList>,
 * }}
 */
const state = { rows: [], q: "", mode: "deals", sort: null, dir: "asc", hidden: new Set(), list: [], listIds: new Set(), shown: [] };
const UNIT_NAMES = { "/100g": "per 100 g", "/100ml": "per 100 mL", "/ea": "per item", "/100sheets": "per 100 sheets", "/m": "per metre" };

// Store badges: initials in each chain's colours (from its logo or site styles).
const STORE_MARKS = {
  "Metro": ["M", "#D81E05", "#fff"],
  "Food Basics": ["FB", "#01893E", "#FDE500"],
  "Super C": ["SC", "#FFD300", "#D81E05"],
  "No Frills": ["NF", "#FFD700", "#000"],
  "FreshCo": ["FC", "#C2D72F", "#042B21"],
  "Sobeys": ["SB", "#35A131", "#fff"],
  "Superstore": ["SS", "#194B9F", "#fff"],
  "Loblaws": ["LB", "#F78E1E", "#000"],
  "Zehrs": ["Z", "#EE3124", "#fff"],
  "Atlantic Superstore": ["AS", "#194B9F", "#fff"],
  "Dominion": ["D", "#E31837", "#fff"],
  "Your Independent Grocer": ["YI", "#D31245", "#fff"],
  "Maxi": ["MX", "#FFDD00", "#E2001A"],
  "Provigo": ["PV", "#E31837", "#fff"],
  "Safeway": ["SW", "#E31837", "#fff"],
  "Thrifty Foods": ["TF", "#00843D", "#fff"],
  "Farm Boy": ["FB", "#940A22", "#fff"],
  "Walmart": ["W", "#0071DC", "#FFC220"],
  "Shoppers Drug Mart": ["SD", "#CC0000", "#fff"],
  "Giant Tiger": ["GT", "#000", "#fff"],
};

const storeMark = (store) =>
  STORE_MARKS[store] ?? [store.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase(), "#8a8a84", "#fff"];

function mark(store, small = false) {
  const [abbr, bg, fg] = storeMark(store); // initials: two letters at most
  return `<span class="mark${small ? " small" : ""}" style="--mark-bg:${bg};--mark-fg:${fg}" title="${esc(store)}" aria-hidden="true">${esc(abbr.slice(0, 2))}</span>`;
}

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const money = (n) => "$" + n.toFixed(2);

// Product links come from the stores' data (and the list, through sync): only https links are
// made into links.
const httpsUrl = (url) => {
  try {
    return url && new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
};
/** `html` (already escaped) as a link to `url` when it's a safe one. */
const link = (url, html) => (httpsUrl(url) ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${html}</a>` : html);

// --- data ---------------------------------------------------------------------------

async function loadData() {
  // the rows only: price history is large and only the worker needs it
  const keys = (await chrome.storage.local.getKeys()).filter((k) => k.startsWith("rows:"));
  const [all, settings, list] = await Promise.all([chrome.storage.local.get(keys), getSettings(), getList()]);
  const sets = /** @type {import("./lib/types.js").SavedRows[]} */ (Object.values(all));
  state.rows = sets.flatMap((s) => s.rows);
  state.settings = settings;
  state.list = list;
  const newest = sets.map((s) => s.ingestedAt).sort().at(-1) ?? "";
  $("subtitle").textContent = state.rows.length
    ? `· ${state.rows.length.toLocaleString()} items · updated ${new Date(newest).toLocaleDateString()}` : "";
  const names = sets.map((s) => s.store).sort();
  $("storeChips").innerHTML = names.length > 1 ? names.map((n) =>
    `<button class="chip" aria-pressed="${!state.hidden.has(n)}" data-store="${esc(n)}" style="--mark-bg:${storeMark(n)[1]};--mark-fg:${storeMark(n)[2]}">${esc(n)}</button>`).join(" ") : "";
  renderSettings(sets);
  refresh();
  renderList();
}

// --- results ------------------------------------------------------------------------

function refresh() {
  state.q = $("q").value.trim();
  state.mode = state.q ? "search" : "deals";
  render();
}

// Returns the rows in order and, unless sorting by price, the heading each row falls under.
function sorted(rows) {
  const sort = state.sort ?? "unit";
  const down = state.dir === "desc";
  let r = [...rows];
  // unknown sizes stay last whichever way the unit prices run
  if (sort === "unit") {
    r.sort(byUnitPrice);
    if (down) r = [...r.filter((x) => x.unitPrice != null).reverse(), ...r.filter((x) => x.unitPrice == null)];
  }
  if (sort === "store") r.sort((a, b) => (down ? b.store.localeCompare(a.store) : a.store.localeCompare(b.store)) || byUnitPrice(a, b));
  if (sort === "price") r.sort((a, b) => (down ? b.price - a.price : a.price - b.price));
  document.querySelectorAll("[data-sort]").forEach((b) => {
    const active = /** @type {HTMLElement} */ (b).dataset.sort === sort;
    b.setAttribute("aria-pressed", String(active));
    /** @type {HTMLElement} */ (b.querySelector(".dir")).textContent = active ? (down ? "↓" : "↑") : "";
  });
  const heading = { unit: (x) => esc(UNIT_NAMES[x.unitLabel] ?? "unknown size"), store: (x) => `${mark(x.store, true)}${esc(x.store)}` }[sort] ?? null;
  return { rows: r, heading };
}

function item(r, i) {
  const brand = r.brand ? `<b>${esc(r.brand)}</b> ` : "";
  const per = r.unitPrice != null ? `${money(r.unitPrice)} ${esc(r.unitLabel.replace("/100", "/100 ").replace("ml", "mL"))}` : "unit price ?";
  const was = r.regularPrice > r.price ? `<s>${money(r.regularPrice)}</s>` : "";
  const off = r.pctOff ? `<span class="off">${Math.round(r.pctOff)}% off</span>` : "";
  const flag = r.flags.length ? `<span class="flag" title="${esc(r.flags.join("; "))}">check price</span>` : "";
  // sold by weight ("/kg", "/lb"): the shelf price is per weight, so say so
  const byWeight = r.size?.startsWith("/");
  const suffix = byWeight ? `<small>${esc(r.size)}</small>` : "";
  const size = byWeight ? "sold by weight" : r.size ?? "size ?";
  const ends = endLabel(r.endsAt, state.today);
  const endsHtml = ends ? ` · <span class="${/today|tomorrow/.test(ends) ? "ends soon" : "ends"}">${ends}</span>` : "";
  return `<li>
    ${mark(r.store)}<div class="name">${link(r.url, `${brand}${esc(r.name)}`)}${flag}</div><div class="price">${was}${money(r.price)}${suffix}</div>${clipButton(r, i)}
    <div class="meta">${esc(size)} · ${esc(r.store)}${r.offer ? ` · <span class="offer">${esc(r.offer)}</span>` : ""}${endsHtml}</div><div class="unit">${per}${off}</div>
  </li>`;
}

function render() {
  if (!state.rows.length) {
    $("status").textContent = "";
    $("results").innerHTML = state.settings?.postalCode
      ? `<div class="empty">No flyers yet. Press <b>Update flyers</b>: it takes a minute or two.</div>`
      : `<div class="empty">Enter your postal code in settings (the gear at the top) to find the flyers near you.</div>`;
    return;
  }
  // sales that ended since the last fetch are left out until the store is fetched again
  state.today = localDay();
  // and those starting later ("weekend only") until their first day
  const ended = state.rows.filter((r) => hasEnded(r.endsAt, state.today)).length;
  const live = state.rows.filter((r) => !hasEnded(r.endsAt, state.today) && !notStarted(r.startsAt, state.today));
  const visible = live.filter((r) => !state.hidden.has(r.store));
  const top = state.mode === "deals" ? deals(visible, 100) : [];
  // the stores shown give no regular prices this week (Farm Boy; a Loblaw banner's flyer from
  // Flipp), so there's nothing to rank by discount: list their items instead
  const noDeals = state.mode === "deals" && !top.length && visible.length > 0;
  const matched = state.mode === "search" ? search(visible, state.q) : noDeals ? visible : top;
  const { rows, heading } = sorted(matched);
  const stores = [...new Set(visible.map((r) => r.store))];
  $("status").textContent = (state.mode === "search"
    ? `${rows.length} match${rows.length === 1 ? "" : "es"} for “${state.q}”`
    : noDeals
      ? `No regular prices to compare at ${stores.length === 1 ? stores[0] : "these stores"} this week · all ${rows.length} items`
      : `Top deals this week · ${rows.length} items`) +
    (ended ? ` · ${ended.toLocaleString()} ended sale${ended === 1 ? "" : "s"} hidden` : "");
  if (!rows.length) {
    $("results").innerHTML = `<div class="empty">${state.mode === "search" ? "Nothing in this week's flyers." : "No discounts found."}</div>`;
    return;
  }
  // a search lists what is the thing ("Bananas") before what only mentions it ("Banana Bread"),
  // within each heading, keeping the chosen sort otherwise; nothing is hidden
  state.shown = (state.mode === "search" ? bestFirst(rows, heading) : rows).slice(0, 300); // what the clip buttons' indexes refer to
  $("results").innerHTML = listHtml(state.shown, heading, 0);
}

// Best matches ahead of the rest within each run of rows under one heading (the whole list
// when there are no headings), so headings still appear once.
function bestFirst(rows, heading) {
  const stats = headStats(state.rows);
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i + 1;
    while (j < rows.length && heading && heading(rows[j]) === heading(rows[i])) j++;
    if (!heading) j = rows.length;
    const run = rows.slice(i, j);
    const best = run.filter((r) => isBestMatch(r, state.q, stats));
    out.push(...best, ...run.filter((r) => !best.includes(r)));
    i = j;
  }
  return out;
}

// Rows as lists under their headings; `offset` keeps clip indexes pointing into state.shown.
function listHtml(rows, heading, offset) {
  if (!rows.length) return "";
  if (!heading) return `<ul>${rows.map((r, i) => item(r, offset + i)).join("")}</ul>`;
  let html = "", label;
  for (const [i, r] of rows.entries()) {
    const l = heading(r);
    if (l !== label) {
      html += `${label === undefined ? "" : "</ul>"}<div class="group">${l}</div><ul>`;
      label = l;
    }
    html += item(r, offset + i);
  }
  return html + "</ul>";
}

// --- grocery list ---------------------------------------------------------------------

function clipButton(r, i) {
  const on = state.listIds.has(listId(r));
  return `<button class="clip" data-clip="${i}" aria-pressed="${on}" title="${on ? "On your list (click to remove)" : "Add to your list"}" aria-label="${on ? "Remove from list" : "Add to list"}">${on ? "✓" : "+"}</button>`;
}

// The list changes on the page at once, then in sync storage for every computer.
async function setList(/** @type {ListEntry[]} */ next) {
  const before = state.list;
  showList(next);
  try {
    await saveList(before, next);
  } catch (err) {
    showList(await getList());
    const msg = /** @type {Error} */ (err).message;
    alert(/quota/i.test(msg) ? "Your list is full: browser sync holds about 200 items. Remove ticked items to make room." : `Couldn't save the list: ${msg}`);
  }
}

function showList(/** @type {ListEntry[]} */ list) {
  if (JSON.stringify(list) === JSON.stringify(state.list)) return;
  state.list = list;
  renderList();
  render(); // the clip buttons
}

// "$8.88", "$8.88 + 1 by weight", "1 by weight"
const listSum = (total, weighed) => [total || !weighed ? money(total) : "", weighed ? `${weighed} by weight` : ""].filter(Boolean).join(" + ");

function renderList() {
  state.listIds = new Set(state.list.map((e) => e.id));
  const left = state.list.filter((e) => !e.done).length;
  $("listCount").hidden = !state.list.length;
  $("listCount").textContent = left || "✓";
  const grouped = (state.grouped = groupList(state.list, state.rows));
  const today = state.today ?? localDay();
  $("listFoot").hidden = !state.list.length;
  if (!state.list.length) {
    $("listBody").innerHTML = `<div class="empty">Nothing on your list yet. Press <b>+</b> next to an item to add it.</div>`;
    return;
  }
  $("listTotal").textContent = `${left} item${left === 1 ? "" : "s"} · ${listSum(grouped.total, grouped.byWeight)}`;
  $("listBody").innerHTML = grouped.groups.map((g) => `<div class="group"><span>${mark(g.store, true)}${esc(g.store)}</span><span>${listSum(g.total, g.byWeight)}</span></div><ul>${
    g.items.map((it) => {
      const name = `${it.brand ? `<b>${esc(it.brand)}</b> ` : ""}${esc(it.name)}`;
      const byWeight = it.size?.startsWith("/");
      const saleEnded = hasEnded(it.endsAt, today);
      const ends = !saleEnded && endLabel(it.endsAt, today);
      // store text is escaped here; only the end-date label is markup
      const meta = [byWeight ? "sold by weight" : it.size, it.offer].filter(Boolean).map(esc);
      if (it.ended) meta.push(`<span class="ended">not in this week's flyer</span>`);
      else if (saleEnded) meta.push(`<span class="ended">sale ended</span>`);
      else if (ends) meta.push(`<span class="${/today|tomorrow/.test(ends) ? "ends soon" : "ends"}">${esc(ends)}</span>`);
      return `<li class="${it.done ? "done" : ""}">
        <input type="checkbox" data-done="${esc(it.id)}" ${it.done ? "checked" : ""} aria-label="Got it">
        <div><div class="name">${link(it.url, name)}</div>
          <div class="meta">${meta.join(" · ")}</div></div>
        <div class="price">${it.price != null ? money(it.price) : ""}${byWeight ? `<small>${esc(it.size)}</small>` : ""}</div>
        <button class="icon small" data-remove="${esc(it.id)}" title="Remove" aria-label="Remove">✕</button>
      </li>`;
    }).join("")}</ul>`).join("");
}

$("results").addEventListener("click", (e) => {
  const b = e.target.closest(".clip");
  if (!b) return;
  const row = state.shown[+b.dataset.clip];
  if (row) setList(toggle(state.list, row));
});
$("listBody").addEventListener("change", (e) => {
  const id = e.target.dataset.done;
  if (id) setList(state.list.map((x) => (x.id === id ? { ...x, done: e.target.checked } : x)));
});
$("listBody").addEventListener("click", (e) => {
  const id = e.target.closest("[data-remove]")?.dataset.remove;
  if (id) setList(state.list.filter((x) => x.id !== id));
});
$("openList").addEventListener("click", () => $("listDialog").showModal());
$("closeList").addEventListener("click", () => $("listDialog").close());
$("listDialog").addEventListener("click", (e) => { if (e.target === $("listDialog")) $("listDialog").close(); });
$("copyList").addEventListener("click", async () => {
  await navigator.clipboard.writeText(listText(state.grouped ?? groupList(state.list, state.rows)));
  $("copyList").textContent = "Copied";
  setTimeout(() => { $("copyList").textContent = "Copy as text"; }, 1500);
});
$("clearDone").addEventListener("click", () => setList(state.list.filter((x) => !x.done)));
$("clearList").addEventListener("click", () => { if (confirm("Clear the whole list?")) setList([]); });

// --- settings, status, export --------------------------------------------------------

function renderSettings(sets) {
  if (document.activeElement !== $("postal")) {
    $("postal").value = state.settings?.postalCode ?? "";
    // a code saved before it was checked may not be valid
    const saved = state.settings?.postalCode;
    showPostal(saved ? "saved" : "", (saved && postalProblem(saved)) || undefined);
  }
  if (state.settings?.postalCode) $("postalNeeded").hidden = true;
  const here = province(state.settings?.postalCode);
  chrome.alarms.get("flyers").then((a) => {
    if (a) $("nextRefresh").textContent = `next: ${new Date(a.scheduledTime).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`;
  });
  const byName = Object.fromEntries(sets.map((s) => [s.store, s]));
  $("storeSettings").innerHTML = (state.settings?.stores ?? []).map((s, i) => {
    const got = byName[s.name];
    const info = got
      ? `${got.rows.length.toLocaleString()} items · ${new Date(got.ingestedAt).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`
      : here && s.provinces && !s.provinces.includes(here) ? `no stores in ${here}`
      : s.enabled ? "not fetched yet" : "off";
    return `<li><label><input type="checkbox" data-i="${i}" ${s.enabled ? "checked" : ""}> ${mark(s.name, true)}${esc(s.name)}</label>
      <span class="meta">${info}</span></li>`;
  }).join("");
}

async function showStatus() {
  const status = await getSession("status");
  const running = !!status?.running;
  $("update").disabled = running;
  $("update").textContent = running ? `Updating… ${status.done ?? 0} of ${status.total ?? "?"} done` : "Update flyers";
  // what each store being fetched is doing now ("Metro: page 12 of 36 · 504 items")
  const active = Object.entries(status?.active ?? {});
  $("progress").hidden = !running || !active.length;
  $("progress").innerHTML = active.map(([name, msg]) => `<span>${mark(name, true)}${esc(name)}: ${esc(msg)}</span>`).join("");
  $("log").textContent = (status?.log ?? []).join("\n") || "No updates yet.";
}

async function exportJson() {
  const all = { ...(await chrome.storage.local.get(null)), sync: await chrome.storage.sync.get(null) };
  const blob = new Blob([JSON.stringify(all, null, 1)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `flyerless-${new Date().toISOString().slice(0, 10)}.json` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000); // Firefox loses a download revoked at once
}

// --- events -------------------------------------------------------------------------

let timer;
$("q").addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(refresh, 60); });
document.querySelectorAll("[data-sort]").forEach((b) => b.addEventListener("click", () => {
  const sort = /** @type {any} */ (/** @type {HTMLElement} */ (b).dataset.sort);
  // clicking the active sort flips its direction; clicking another starts it ascending
  if ((state.sort ?? "unit") === sort) state.dir = state.dir === "asc" ? "desc" : "asc";
  else { state.sort = sort; state.dir = "asc"; }
  render();
}));
$("storeChips").addEventListener("click", (e) => {
  const s = e.target.dataset?.store; if (!s) return;
  state.hidden.has(s) ? state.hidden.delete(s) : state.hidden.add(s);
  e.target.setAttribute("aria-pressed", !state.hidden.has(s));
  render();
});
$("storeSettings").addEventListener("change", async (e) => {
  const i = e.target.dataset?.i; if (i === undefined || !state.settings) return;
  const { id } = state.settings.stores[i];
  await saveSettings((s) => { for (const x of s.stores) if (x.id === id) x.enabled = e.target.checked; });
});
// Postal code: checked when it's entered, saved only when valid, with a ✓ once saved.
/** @param {"saved" | ""} kind @param {string} [problem] */
function showPostal(kind, problem) {
  $("postalState").textContent = problem ?? (kind === "saved" ? "✓ Saved" : "");
  $("postalState").className = problem ? "postalState bad" : "postalState good";
  $("postal").setAttribute("aria-invalid", problem ? "true" : "false");
}
$("postal").addEventListener("input", () => showPostal(""));
$("postal").addEventListener("change", async (e) => {
  const postal = formatPostal(e.target.value);
  e.target.value = postal;
  const had = (await getSettings()).postalCode;
  if (!postal) {
    await saveSettings((s) => { delete s.postalCode; });
    return showPostal("");
  }
  const problem = postalProblem(postal, await packaged("data/fsa.json"));
  if (problem) return showPostal("", problem);
  await saveSettings((s) => { s.postalCode = postal; });
  showPostal("saved");
  if (!had) firstFetch();
});
// every flyer depends on where you are: without a postal code, ask for one instead
function askForPostal() {
  $("postalNeeded").hidden = false;
  $("settings").showModal();
  $("postal").focus();
}
// Firefox treats host permissions as optional and starts without them; they can only be asked
// for from a click. Chrome grants them at install, so the prompt never shows there.
const SITES = { origins: chrome.runtime.getManifest().host_permissions ?? [] };
async function checkAccess() {
  const ok = await chrome.permissions.contains(SITES);
  $("access").hidden = ok;
  return ok;
}
$("grantAccess").addEventListener("click", async () => {
  if (await chrome.permissions.request(SITES)) { checkAccess(); firstFetch(); }
});
// First run: once there's a postal code and site access, fetch the flyers without waiting for
// Update. Only while nothing has been fetched; after that, changes wait for Update.
async function firstFetch() {
  const settings = await getSettings();
  if (state.rows.length || !settings.postalCode || !(await chrome.permissions.contains(SITES))) return;
  chrome.runtime.sendMessage({ type: "update" });
}
chrome.permissions.onAdded.addListener(checkAccess);
chrome.permissions.onRemoved.addListener(checkAccess);
$("update").addEventListener("click", async () => {
  if (!state.settings?.postalCode) askForPostal();
  else if (await chrome.permissions.contains(SITES)) chrome.runtime.sendMessage({ type: "update" });
  else if (await chrome.permissions.request(SITES)) { checkAccess(); chrome.runtime.sendMessage({ type: "update" }); }
});
// settings dialog: the gear opens it; the ✕, Esc or a click outside it closes it
$("openSettings").addEventListener("click", () => $("settings").showModal());
$("closeSettings").addEventListener("click", () => $("settings").close());
$("settings").addEventListener("click", (e) => { if (e.target === $("settings")) $("settings").close(); });
$("export").addEventListener("click", exportJson);
$("clear").addEventListener("click", () => { $("clearConfirm").hidden = false; });
$("clearYes").addEventListener("click", async () => {
  // the settings stay; the list goes from every computer
  await chrome.storage.local.clear();
  await chrome.storage.sync.remove(Object.keys(await chrome.storage.sync.get(null)).filter((k) => k.startsWith(LIST_PREFIX)));
  $("clearConfirm").hidden = true;
  loadData();
});
document.addEventListener("keydown", (e) => {
  if ($("settings").open || $("listDialog").open) return; // Esc closes the dialog, and keys typed there stay there
  if (e.key === "/" && document.activeElement !== $("q")) { e.preventDefault(); $("q").focus(); }
  if (e.key === "Escape") { $("q").value = ""; state.sort = null; state.dir = "asc"; refresh(); }
});
// Not storage.local: its change events carry the old and new flyers and price histories,
// megabytes per store. The worker sets the small `rowsSaved` session key after each save.
let reload;
chrome.storage.session.onChanged.addListener((changes) => {
  if (changes.status) showStatus();
  if (changes.rowsSaved) { clearTimeout(reload); reload = setTimeout(loadData, 300); }
});
// from this page, or another computer through sync
chrome.storage.sync.onChanged.addListener((changes) => {
  const keys = Object.keys(changes);
  if (keys.includes("prefs")) loadData();
  else if (keys.some((k) => k.startsWith(LIST_PREFIX))) getList().then(showList);
});

// first run: ask for the postal code, which most stores need
loadData().then(() => { if (!state.settings?.postalCode) askForPostal(); });
showStatus();
checkAccess();

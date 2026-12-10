#!/usr/bin/env node
// Take the README screenshot and the Chrome Web Store images: start a headless browser with
// the extension from this checkout and a throwaway profile, fill it with the sample items
// below, and capture the app page. Nothing is fetched: every outside host is unresolvable.
//
//   node scripts/screenshot.mjs [search term]   docs/screenshot.png, searching for the term
//   node scripts/screenshot.mjs --store         docs/store/: 1280x800 screenshots, 440x280 tile
//
// BROWSER_BIN picks the browser (see scripts/browser.sh). Drives it over the DevTools protocol
// with Node's built-in WebSocket: no packages.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRows } from "../extension/lib/catalog.js";
import { toggle } from "../extension/lib/list.js";
import { listWrites } from "../extension/lib/sync.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const extDir = join(root, "extension");
const store = process.argv[2] === "--store";
const term = (!store && process.argv[2]) || "coffee";
const browserBin = execFileSync(join(root, "scripts", "browser.sh"), { encoding: "utf8" }).trim();

// Chromium derives an unpacked extension's id from its folder's path (as `just ext-id` does).
const extId = createHash("sha256").update(extDir).digest("hex").slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));

// Sample items, not real flyer prices. Sizes go through the extension's own parser.
const day = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("en-CA"); // YYYY-MM-DD
};
const sunday = (7 - new Date().getDay()) % 7 || 7;
const SAMPLE = {
  "Metro": [
    { name: "Medium Roast Ground Coffee", brand: null, price: 9.99, regularPrice: 13.99, size: "925 g" },
    { name: "Dark Roast Whole Bean Coffee", brand: null, price: 7.99, regularPrice: 10.49, size: "340 g" },
    { name: "Salted Butter", brand: null, price: 5.49, regularPrice: 6.99, size: "454 g" },
    { name: "Navel Oranges", brand: null, price: 3.99, regularPrice: 6.99, size: "1.36 kg" },
  ],
  "No Frills": [
    { name: "Original Blend Ground Coffee", brand: null, price: 11.88, regularPrice: 14.49, size: "930 g", endsAt: day(sunday) },
    { name: "Coffee Pods, Medium Roast", brand: null, price: 17.99, regularPrice: 24.99, size: "30 un" },
    { name: "Boneless Skinless Chicken Breasts", brand: null, price: 11.00, regularPrice: 19.82, size: "/kg" },
  ],
  "Walmart": [
    { name: "Instant Coffee", brand: null, price: 6.97, regularPrice: 8.47, size: "200 g" },
    { name: "Coffee Pods, Breakfast Blend", brand: null, price: 22.97, regularPrice: null, size: "48 un" },
    { name: "Bathroom Tissue, Double Rolls", brand: null, price: 9.97, regularPrice: 14.97, size: "24 x 198 sheets" },
  ],
  "Sobeys": [
    { name: "Fair Trade Organic Coffee", brand: null, price: 8.99, regularPrice: 12.99, size: "300 g", offer: "2 for $17.98" },
    { name: "Cold Brew Coffee", brand: null, price: 4.99, regularPrice: 5.99, size: "1 L" },
    { name: "Greek Yogurt, Plain", brand: null, price: 3.99, regularPrice: 6.79, size: "750 g", endsAt: day(1) },
  ],
  "FreshCo": [
    { name: "Coffee Cream 18%", brand: null, price: 2.49, regularPrice: 3.29, size: "473 mL" },
    { name: "Colombian Ground Coffee", brand: null, price: 6.99, regularPrice: 9.99, size: "642 g", endsAt: day(1) },
    { name: "Strawberries", brand: null, price: 2.99, regularPrice: 5.49, size: "454 g" },
  ],
  "Food Basics": [
    { name: "Espresso Whole Bean Coffee", brand: null, price: 12.99, regularPrice: 16.99, size: "907 g" },
    { name: "Large White Eggs", brand: null, price: 3.88, regularPrice: 4.99, size: "12 un" },
  ],
  "Farm Boy": [
    { name: "Single Origin Coffee Beans", brand: null, price: 9.99, regularPrice: null, size: "340 g" },
    { name: "Sourdough Loaf", brand: null, price: 4.99, regularPrice: null, size: "680 g" },
  ],
};
const rowsByStore = Object.fromEntries(Object.entries(SAMPLE).map(([s, items]) => [s, buildRows(s, items, {})]));
const seed = Object.fromEntries(Object.entries(rowsByStore).map(([s, rows]) => [
  `rows:${s.toLowerCase().replace(/\s+/g, "")}`,
  { store: s, source: "sample data", ingestedAt: new Date().toISOString(), format: 0, rows },
]));
// a few items on the grocery list, one ticked off
let list = [];
for (const [s, i] of [["Metro", 0], ["Metro", 2], ["No Frills", 2], ["FreshCo", 2], ["Sobeys", 2]]) list = toggle(list, rowsByStore[s][i]);
list[1] = { ...list[1], done: true };

// Each shot: viewport size and scale (the image is both multiplied), and what to show.
const SHOTS = store
  ? [
    { out: "docs/store/screenshot-search.png", width: 1024, height: 640, scale: 1.25, search: term },
    { out: "docs/store/screenshot-deals.png", width: 1024, height: 640, scale: 1.25, search: "" },
    { out: "docs/store/screenshot-list.png", width: 1024, height: 640, scale: 1.25, search: "", dialog: "listDialog" },
    { out: "docs/store/promo-tile.png", width: 440, height: 280, scale: 1, html: promoTile(440, 280) },
    { out: "docs/store/marquee-tile.png", width: 1400, height: 560, scale: 1, html: promoTile(1400, 560) },
    // the store asks for 96x96 artwork with 16 px of transparent padding
    { out: "docs/store/icon-128.png", width: 128, height: 128, scale: 1, html: storeIcon(), transparent: true },
  ]
  : [{ out: "docs/screenshot.png", width: 1000, height: 820, scale: 2, search: term, noList: true }];

const profile = mkdtempSync(join(tmpdir(), "flyerless-shot-"));
const browser = spawn(browserBin, [
  "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0",
  "--no-first-run", "--no-default-browser-check", "--hide-scrollbars",
  `--load-extension=${extDir}`, `--disable-extensions-except=${extDir}`,
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
  "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const port = await waitFor(() => readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const cdp = await connect(webSocketDebuggerUrl);

  const { targetId } = await cdp("Target.createTarget", { url: `chrome-extension://${extId}/app.html` });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  const page = (method, params) => cdp(method, params, sessionId);
  const run = async (expression) => {
    const r = await page("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

  // once the worker has started (its alarms are set) and found no postal code, so it doesn't
  // start an update: a sample postal code (settings live in sync storage) and the items
  await waitFor(() => run("chrome.alarms.get('daily').then((a) => !!a)").then((ok) => ok || null));
  await sleep(1000);
  await run(`(async () => {
    await chrome.storage.sync.set({ prefs: { postalCode: "K1A 0B1" } });
    await chrome.storage.local.set(${JSON.stringify(seed)});
  })()`);

  for (const shot of SHOTS) {
    await page("Emulation.setDeviceMetricsOverride", { width: shot.width, height: shot.height, deviceScaleFactor: shot.scale, mobile: false });
    if (shot.html) {
      if (shot.transparent) await page("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
      await page("Page.navigate", { url: `data:text/html;base64,${Buffer.from(shot.html).toString("base64")}` });
      await sleep(500);
    } else {
      // the list is one sync key per item (see extension/lib/sync.js)
      await run(`(async () => {
        const old = Object.keys(await chrome.storage.sync.get(null)).filter((k) => k.startsWith("li:"));
        await chrome.storage.sync.remove(old);
        await chrome.storage.sync.set(${JSON.stringify(shot.noList ? {} : listWrites([], list).set)});
      })()`);
      await page("Page.reload");
      await waitFor(() => run("document.querySelectorAll('#results li').length").then((n) => n || null));
      await run(`(() => { const q = document.getElementById("q"); q.value = ${JSON.stringify(shot.search)}; q.dispatchEvent(new Event("input")); })()`);
      await sleep(400);
      await run("document.activeElement.blur()");
      if (shot.dialog) await run(`document.getElementById(${JSON.stringify(shot.dialog)}).showModal(); document.activeElement.blur()`);
      await sleep(200);
    }
    const { data } = await page("Page.captureScreenshot", { format: "png" });
    const out = join(root, shot.out);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, Buffer.from(data, "base64"));
    console.log(`Saved ${shot.out} (${shot.width * shot.scale}x${shot.height * shot.scale})`);
  }
} finally {
  browser.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}

// The store icon: the extension's icon at 96 px, centred in a transparent 128 px square.
function storeIcon() {
  const icon = readFileSync(join(extDir, "icons", "logo.svg"), "utf8");
  return `<!DOCTYPE html><html><body style="margin:0;background:transparent">
    <div style="width:96px;height:96px;margin:16px">${icon}</div></body></html>`;
}

// The store's small promo tile: the icon, the name and the tagline on the brand green.
function promoTile(width, height) {
  const k = height / 280; // sizes below are for the small tile
  const icon = readFileSync(join(extDir, "icons", "logo.svg"), "utf8")
    .replace('<rect width="128" height="128" rx="28" fill="#1f7a4d"/>', '<rect width="128" height="128" rx="28" fill="#fff"/>')
    .replace('fill="#fff" stroke="#fff"', 'fill="#1f7a4d" stroke="#1f7a4d"')
    .replace('<circle cx="50" cy="64" r="10" fill="#1f7a4d"/>', '<circle cx="50" cy="64" r="10" fill="#fff"/>');
  return `<!DOCTYPE html><html><body style="margin:0;width:${width}px;height:${height}px;background:#1f7a4d;color:#fff;
    font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;display:flex;flex-direction:column;
    align-items:center;justify-content:center;gap:${14 * k}px;text-align:center">
    <div style="display:flex;align-items:center;gap:${18 * k}px">
      <div style="width:${84 * k}px;height:${84 * k}px">${icon}</div>
      <div style="font-size:${54 * k}px;font-weight:700;letter-spacing:-${k}px">Flyerless</div>
    </div>
    <div style="font-size:${21 * k}px;opacity:.92">Every grocery flyer near you,<br>in one search</div>
  </body></html>`;
}

async function waitFor(get, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    try {
      const v = await get();
      if (v) return v;
    } catch { /* not ready yet */ }
  }
  throw new Error("Timed out waiting for the browser");
}

/** A minimal DevTools protocol client: send(method, params, sessionId) -> result. */
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(String(data));
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(`${msg.error.message}`));
    else p.resolve(msg.result);
  };
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
  });
}

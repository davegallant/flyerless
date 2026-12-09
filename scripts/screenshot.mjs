#!/usr/bin/env node
// Take the README screenshot (docs/screenshot.png): start headless Brave with the extension
// from this checkout and a throwaway profile, fill it with the sample items below, search, and
// capture the app page. Nothing is fetched: every outside host is unresolvable.
//
//   node scripts/screenshot.mjs [search term]     (BRAVE_BIN picks another Chromium browser)
//
// Drives the browser over the DevTools protocol with Node's built-in WebSocket: no packages.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRows } from "../extension/lib/catalog.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const extDir = join(root, "extension");
const out = join(root, "docs", "screenshot.png");
const term = process.argv[2] ?? "coffee";
const brave = process.env.BRAVE_BIN ??
  (process.platform === "darwin" ? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" : "brave");
const WIDTH = 1000;
const HEIGHT = 820;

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
  ],
  "No Frills": [
    { name: "Original Blend Ground Coffee", brand: null, price: 11.88, regularPrice: 14.49, size: "930 g", endsAt: day(sunday) },
    { name: "Coffee Pods, Medium Roast", brand: null, price: 17.99, regularPrice: 24.99, size: "30 un" },
  ],
  "Walmart": [
    { name: "Instant Coffee", brand: null, price: 6.97, regularPrice: 8.47, size: "200 g" },
    { name: "Coffee Pods, Breakfast Blend", brand: null, price: 22.97, regularPrice: null, size: "48 un" },
  ],
  "Sobeys": [
    { name: "Fair Trade Organic Coffee", brand: null, price: 8.99, regularPrice: 12.99, size: "300 g", offer: "2 for $17.98" },
    { name: "Cold Brew Coffee", brand: null, price: 4.99, regularPrice: 5.99, size: "1 L" },
  ],
  "FreshCo": [
    { name: "Coffee Cream 18%", brand: null, price: 2.49, regularPrice: 3.29, size: "473 mL" },
    { name: "Colombian Ground Coffee", brand: null, price: 6.99, regularPrice: 9.99, size: "642 g", endsAt: day(1) },
  ],
  "Food Basics": [
    { name: "Espresso Whole Bean Coffee", brand: null, price: 12.99, regularPrice: 16.99, size: "907 g" },
  ],
  "Farm Boy": [
    { name: "Single Origin Coffee Beans", brand: null, price: 9.99, regularPrice: null, size: "340 g" },
  ],
};
const seed = Object.fromEntries(Object.entries(SAMPLE).map(([store, items]) => [
  `rows:${store.toLowerCase().replace(/\s+/g, "")}`,
  { store, source: "sample data", ingestedAt: new Date().toISOString(), format: 0, rows: buildRows(store, items, {}) },
]));

const profile = mkdtempSync(join(tmpdir(), "flyerless-shot-"));
const browser = spawn(brave, [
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
  await page("Emulation.setDeviceMetricsOverride", { width: WIDTH, height: HEIGHT, deviceScaleFactor: 2, mobile: false });
  await page("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });

  // the worker writes the store list on install; add a sample postal code and the items
  await waitFor(() => run("chrome.storage.local.get('settings').then((r) => !!r.settings)").then((ok) => ok || null));
  await run(`(async () => {
    const { settings } = await chrome.storage.local.get("settings");
    await chrome.storage.local.set({ ...${JSON.stringify(seed)}, settings: { ...settings, postalCode: "K1A 0B1" } });
  })()`);
  await page("Page.reload");
  await waitFor(() => run("document.querySelectorAll('#results li').length").then((n) => n || null));
  await run(`(() => { const q = document.getElementById("q"); q.value = ${JSON.stringify(term)}; q.dispatchEvent(new Event("input")); })()`);
  await sleep(500);
  await run("document.activeElement.blur()");

  const { data } = await page("Page.captureScreenshot", { format: "png" });
  writeFileSync(out, Buffer.from(data, "base64"));
  console.log(`Saved ${out}`);
} finally {
  browser.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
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

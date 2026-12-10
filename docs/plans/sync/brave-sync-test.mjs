// Does chrome.storage.sync data travel through Brave Sync? Two throwaway profiles join a new
// sync chain; profile A writes a value, profile B waits for it. The chain is deleted at the end.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const extDir = join(here, "probe");
const BIN = "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const headless = !process.argv.includes("--headful");
const extId = createHash("sha256").update(extDir).digest("hex").slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

async function launch(name) {
  const profile = mkdtempSync(join(tmpdir(), `synctest-${name}-`));
  const proc = spawn(BIN, [
    ...(headless ? ["--headless=new"] : []), `--user-data-dir=${profile}`, "--remote-debugging-port=0",
    "--no-first-run", "--no-default-browser-check", `--load-extension=${extDir}`,
    `--disable-extensions-except=${extDir}`, "about:blank",
  ], { stdio: "ignore" });
  const port = await waitFor(() => readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]);
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const cdp = await connect(webSocketDebuggerUrl);
  return { cdp, close: async () => { proc.kill(); await sleep(800); rmSync(profile, { recursive: true, force: true }); } };
}

async function open(cdp, url) {
  const { targetId } = await cdp("Target.createTarget", { url });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  await sleep(2500);
  return async (expression) => {
    const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
}
const webui = (msg, ...args) => `import("chrome://resources/js/cr.js").then((m) => m.sendWithPromise(${[msg, ...args].map((a) => JSON.stringify(a)).join(",")}))`;

const A = await launch("a");
const B = await launch("b");
try {
  const setA = await open(A.cdp, "brave://settings/braveSync/setup");
  const setB = await open(B.cdp, "brave://settings/braveSync/setup");
  const code = await setA(webui("SyncSetupGetSyncCode"));
  log("chain code:", code.split(" ").length, "words");
  log("A joins:", await setA(webui("SyncSetupSetSyncCode", code)));
  await sleep(3000);
  log("B joins:", await setB(webui("SyncSetupSetSyncCode", code)));
  // turn on the Extensions sync type (it carries extension settings), as the settings toggle does
  const enableExtensions = `import("chrome://resources/js/cr.js").then((cr) => new Promise((resolve) => {
    cr.addWebUiListener("sync-prefs-changed", (prefs) => resolve(prefs));
    chrome.send("SyncPrefsDispatch");
  })).then(async (prefs) => {
    const want = {};
    for (const [k, v] of Object.entries(prefs)) if (k.endsWith("Synced")) want[k] = v;
    want.syncAllDataTypes = false;
    want.extensionsSynced = true;
    const cr = await import("chrome://resources/js/cr.js");
    await cr.sendWithPromise("SyncSetupSetDatatypes", JSON.stringify(want));
    return Object.entries(want).filter(([, v]) => v).map(([k]) => k).join(",");
  })`;
  log("A types:", await setA(enableExtensions));
  log("B types:", await setB(enableExtensions));
  await sleep(10000);

  const extA = await open(A.cdp, `chrome-extension://${extId}/page.html`);
  const extB = await open(B.cdp, `chrome-extension://${extId}/page.html`);
  const stamp = `from A at ${Date.now()}`;
  await extA(`chrome.storage.sync.set({ probe: ${JSON.stringify(stamp)} })`);
  log("A wrote:", stamp);

  let got = null;
  for (const end = Date.now() + 240_000; Date.now() < end && !got; await sleep(5000)) {
    got = (await extB("chrome.storage.sync.get('probe')")).probe === stamp;
    if (!got) got = null;
  }
  log(got ? "RESULT: B received A's storage.sync value" : "RESULT: B did NOT receive it within 4 minutes");

  // what sync says about the types, for the record
  for (const [name, b] of [["A", A], ["B", B]]) {
    const si = await open(b.cdp, "brave://sync-internals");
    await sleep(3000);
    const text = await si("document.body.innerText");
    const lines = text.split("\n").filter((l) => /Extension settings|^Extensions|Bookmarks|Transport State|Sync Feature Enabled|Disable Reasons/.test(l));
    log(`${name} sync-internals:`, JSON.stringify(lines.slice(0, 12)));
  }
  log("delete chain:", await setA(webui("SyncPermanentlyDeleteAccount")).catch((e) => `failed: ${e.message}`));
} finally {
  await A.close();
  await B.close();
}

async function waitFor(get, ms = 20000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    try { const v = await get(); if (v) return v; } catch { /* not yet */ }
  }
  throw new Error("timed out");
}
async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(String(data));
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
  };
  return (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    pending.set(++id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId && { sessionId }) }));
  });
}

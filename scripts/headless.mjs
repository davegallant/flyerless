// Shared by screenshot.mjs and export-names.mjs: start a headless Chromium-family browser with the
// extension from this checkout and a given profile, with every outside host unresolvable, and
// drive it over the DevTools protocol with Node's built-in WebSocket. No packages.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const extDir = join(root, "extension");

/** The browser to run (see scripts/browser.sh). */
export const browserBin = () => execFileSync(join(root, "scripts", "browser.sh"), { encoding: "utf8" }).trim();

/** Chromium derives an unpacked extension's id from its folder's path (as `just ext-id` does). */
export const extId = createHash("sha256").update(extDir).digest("hex").slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => String.fromCharCode(97 + parseInt(c, 16)));

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Polls `get` until it returns something truthy. */
export async function waitFor(get, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) {
    try {
      const v = await get();
      if (v) return v;
    } catch { /* not ready yet */ }
  }
  throw new Error("Timed out waiting for the browser");
}

/**
 * Starts the browser on `profile` and opens the app page. Returns `page(method, params)` for
 * DevTools calls on it, `run(expression)` for its value, and `close()`.
 * @param {string} bin @param {string} profile @param {string[]} [extraArgs]
 */
export async function openApp(bin, profile, extraArgs = []) {
  const browser = spawn(bin, [
    "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0",
    "--no-first-run", "--no-default-browser-check", ...extraArgs,
    `--load-extension=${extDir}`, `--disable-extensions-except=${extDir}`,
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "about:blank",
  ], { stdio: "ignore" });
  const close = async () => {
    browser.kill();
    await sleep(500);
  };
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
    return { page, run, close };
  } catch (e) {
    await close();
    throw e;
  }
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

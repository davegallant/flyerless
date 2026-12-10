// Writes extension/test/catalog-names.json: every product name the dev profile has stored,
// by store, for the search tests. Copies the extension's storage out of the profile `just chrome`
// uses (so the browser can stay open), opens the app headless with every outside host
// unresolvable, and reads chrome.storage.local over the DevTools protocol. No packages.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const extDir = join(root, "extension");
const extId = createHash("sha256").update(extDir).digest("hex").slice(0, 32)
  .replace(/[0-9a-f]/g, (c) => "abcdefghijklmnop"[parseInt(c, 16)]);
const bin = execFileSync(join(root, "scripts", "browser.sh"), { encoding: "utf8" }).trim();
const name = /brave/i.test(bin) ? "brave" : /chromium/i.test(bin) ? "chromium" : "chrome";
const source = join(root, `.${name}-profile`, "Default", "Local Extension Settings", extId);
if (!existsSync(source)) throw new Error(`No stored flyers in .${name}-profile: run \`just chrome\` and update the flyers first`);

const profile = mkdtempSync(join(tmpdir(), "flyerless-names-"));
const storage = join(profile, "Default", "Local Extension Settings", extId);
mkdirSync(dirname(storage), { recursive: true });
cpSync(source, storage, { recursive: true });
rmSync(join(storage, "LOCK"), { force: true });

const browser = spawn(bin, [
  "--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run",
  `--load-extension=${extDir}`, `--disable-extensions-except=${extDir}`,
  "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "about:blank",
], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let port;
  for (let i = 0; i < 75 && !port; i++) {
    try { port = readFileSync(join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { await sleep(200); }
  }
  if (!port) throw new Error("Timed out waiting for the browser");
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ({ data }) => {
    const msg = JSON.parse(String(data));
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  };
  const cdp = (method, params = {}, sessionId) =>
    new Promise((resolve) => { pending.set(++id, resolve); ws.send(JSON.stringify({ id, method, params, sessionId })); });

  const { result: { targetId } } = await cdp("Target.createTarget", { url: `chrome-extension://${extId}/app.html` });
  const { result: { sessionId } } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  let byStore;
  for (let i = 0; i < 50 && !byStore; i++) {
    await sleep(200);
    const r = await cdp("Runtime.evaluate", {
      expression: `chrome.storage.local.get(null).then((all) => Object.fromEntries(Object.entries(all)
        .filter(([k]) => k.startsWith("rows:")).map(([, v]) => [v.store, v.rows.map((x) => x.name)])))`,
      awaitPromise: true, returnByValue: true,
    }, sessionId);
    const value = r.result?.result?.value;
    if (value && Object.keys(value).length) byStore = value;
  }
  if (!byStore) throw new Error("No flyer rows in the copied storage");
  const sorted = Object.fromEntries(Object.keys(byStore).sort().map((s) => [s, [...byStore[s]].sort()]));
  const out = join(extDir, "test", "catalog-names.json");
  writeFileSync(out, `{\n${Object.entries(sorted).map(([s, names]) => `  ${JSON.stringify(s)}: [\n${names.map((n) => `    ${JSON.stringify(n)}`).join(",\n")}\n  ]`).join(",\n")}\n}\n`);
  const total = Object.values(sorted).reduce((n, a) => n + a.length, 0);
  console.log(`Wrote ${total} names from ${Object.keys(sorted).length} stores to extension/test/catalog-names.json`);
} finally {
  browser.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(0);

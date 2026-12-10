// Writes extension/test/catalog-names.json: every product name the dev profile has stored,
// by store, for the search tests. Copies the extension's storage out of the profile `just chrome`
// uses (so the browser can stay open), opens the app headless with every outside host
// unresolvable, and reads chrome.storage.local over the DevTools protocol. No packages.
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { browserBin, extDir, extId, openApp, root, sleep } from "./headless.mjs";

const bin = browserBin();
const name = /brave/i.test(bin) ? "brave" : /chromium/i.test(bin) ? "chromium" : "chrome";
const source = join(root, `.${name}-profile`, "Default", "Local Extension Settings", extId);
if (!existsSync(source)) throw new Error(`No stored flyers in .${name}-profile: run \`just chrome\` and update the flyers first`);

const profile = mkdtempSync(join(tmpdir(), "flyerless-names-"));
const storage = join(profile, "Default", "Local Extension Settings", extId);
mkdirSync(dirname(storage), { recursive: true });
cpSync(source, storage, { recursive: true });
rmSync(join(storage, "LOCK"), { force: true });

const { run, close } = await openApp(bin, profile);
try {
  let byStore;
  for (let i = 0; i < 50 && !byStore; i++) {
    await sleep(200);
    const value = await run(`chrome.storage.local.get(null).then((all) => Object.fromEntries(Object.entries(all)
      .filter(([k]) => k.startsWith("rows:")).map(([, v]) => [v.store, v.rows.map((x) => x.name)])))`).catch(() => null);
    if (value && Object.keys(value).length) byStore = value;
  }
  if (!byStore) throw new Error("No flyer rows in the copied storage");
  const sorted = Object.fromEntries(Object.keys(byStore).sort().map((s) => [s, [...byStore[s]].sort()]));
  const out = join(extDir, "test", "catalog-names.json");
  writeFileSync(out, `{\n${Object.entries(sorted).map(([s, names]) => `  ${JSON.stringify(s)}: [\n${names.map((n) => `    ${JSON.stringify(n)}`).join(",\n")}\n  ]`).join(",\n")}\n}\n`);
  const total = Object.values(sorted).reduce((n, a) => n + a.length, 0);
  console.log(`Wrote ${total} names from ${Object.keys(sorted).length} stores to extension/test/catalog-names.json`);
} finally {
  await close();
  rmSync(profile, { recursive: true, force: true });
}
process.exit(0);

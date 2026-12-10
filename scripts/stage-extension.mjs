#!/usr/bin/env node
// Copy only the files the extension ships into dist/extension, so store packages and lint
// never pick up tests, scripts or other repo files. Add new runtime files or folders to FILES.
import { cpSync, existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "extension");
const out = join(root, "dist", "extension");
const FILES = [
  "manifest.json",
  "app.html",
  "app.css",
  "app.js",
  "background.js",
  "offscreen.html",
  "offscreen.js",
  "frames.js",
  "content",
  "data",
  "icons",
  "lib",
];

rmSync(out, { recursive: true, force: true });
for (const file of FILES) {
  const source = join(src, file);
  if (!existsSync(source)) throw new Error(`Missing extension file: ${file}`);
  cpSync(source, join(out, file), { recursive: true });
}
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));
console.log(`Staged ${FILES.length + 1} entries in dist/extension`);

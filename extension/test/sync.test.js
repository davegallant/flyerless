import assert from "node:assert/strict";
import { test } from "node:test";
import { toggle } from "../lib/list.js";
import { STORES } from "../lib/stores.js";
import { listFromSync, listKey, listWrites, migration, prefsFrom, settingsFrom } from "../lib/sync.js";

const pb = { store: "Metro", brand: "Kraft", name: "Peanut Butter", size: "1 kg", price: 5.99, flags: [] };
const pork = { store: "Food Basics", name: "Pork Loin", size: "/kg", price: 4.39, flags: [] };

test("settings come from the code's stores with the saved choices on top", () => {
  const s = settingsFrom({ postalCode: "N6A 1A1", enabled: { metro: false, gone: true } });
  assert.equal(s.postalCode, "N6A 1A1");
  assert.deepEqual(s.stores.map((x) => x.id), STORES.map((x) => x.id)); // a store removed from the code stays gone
  assert.equal(s.stores.find((x) => x.id === "metro")?.enabled, false);
  assert.equal(s.stores.find((x) => x.id === "walmart")?.enabled, true); // not chosen: the default
  assert.deepEqual(settingsFrom(undefined).postalCode, undefined);
});

test("prefs round-trip through settings", () => {
  const prefs = { postalCode: "H2X 1Y4", enabled: Object.fromEntries(STORES.map((s) => [s.id, s.id !== "zehrs"])) };
  assert.deepEqual(prefsFrom(settingsFrom(prefs)), prefs);
  assert.equal("postalCode" in prefsFrom(settingsFrom({})), false);
});

test("list keys are short, stable and distinct", () => {
  const a = listKey("Metro|kraft peanut butter 1 kg");
  assert.equal(a, listKey("Metro|kraft peanut butter 1 kg"));
  assert.notEqual(a, listKey("Metro|kraft peanut butter 500 g"));
  assert.match(a, /^li:[0-9a-z]{1,7}$/);
  assert.notEqual(listKey("Super C|crème glacée"), listKey("Super C|creme glacee"));
});

test("the list is read back in the order it was clipped, ignoring other keys", () => {
  const list = toggle(toggle([], pork, 2), pb, 1);
  const all = { prefs: {}, ...listWrites([], list).set };
  assert.deepEqual(listFromSync(all).map((e) => e.name), ["Peanut Butter", "Pork Loin"]);
});

test("only changed items are written", () => {
  const before = toggle(toggle([], pb, 1), pork, 2);
  // adding
  assert.deepEqual(Object.keys(listWrites([], before).set).length, 2);
  // ticking one off writes just that one
  const ticked = before.map((e) => (e.name === "Pork Loin" ? { ...e, done: true } : e));
  const w = listWrites(before, ticked);
  assert.deepEqual(Object.keys(w.set), [listKey(before[1].id)]);
  assert.deepEqual(w.remove, []);
  // removing
  const r = listWrites(before, [before[1]]);
  assert.deepEqual(r.set, {});
  assert.deepEqual(r.remove, [listKey(before[0].id)]);
});

test("migration copies local data into an empty sync", () => {
  const list = toggle([], pb, 1);
  const set = migration({ settings: settingsFrom({ postalCode: "N6A 1A1" }), list }, {});
  assert.equal(set.prefs.postalCode, "N6A 1A1");
  assert.deepEqual(listFromSync(set), list);
});

test("migration keeps another computer's choices and merges the lists", () => {
  const theirs = toggle(toggle([], pb, 1), pork, 2);
  const sync = { prefs: { postalCode: "M5V 1J1" }, ...listWrites([], theirs).set };
  const mine = toggle(toggle([], pb, 5), { ...pb, size: "500 g" }, 6);
  const set = migration({ settings: settingsFrom({ postalCode: "N6A 1A1" }), list: mine }, sync);
  assert.equal(set.prefs, undefined);
  assert.deepEqual(Object.values(set).map((e) => e.size), ["500 g"]); // the peanut butter both had stays theirs
  assert.deepEqual(migration({}, {}), {}); // nothing local, nothing written (a new computer waits for sync)
});

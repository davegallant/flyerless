import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buildRows, deals, flyerNotOut, flyerWeek, lastWeekCount, pricedCount, pruneHistory, search } from "../lib/catalog.js";
import { lastPage, pageUrl, parsePage, unescapeHtml } from "../lib/metro.js";

const SAMPLE = readFileSync(new URL("./metro-sample.html", import.meta.url), "utf8");

test("metro parser reads the sample", () => {
  const items = Object.fromEntries(parsePage(SAMPLE).map((i) => [i.name, i]));
  const pb = items["Smooth Peanut Butter"];
  assert.deepEqual([pb.brand, pb.size, pb.price, pb.regularPrice], ["Nutty Farms", "1 kg", 5.99, 7.49]);
  assert.equal(items["Peanut Butter Cookies"].regularPrice, null);
  assert.deepEqual([items.Bananas.price, items.Bananas.size], [1.52, "/kg"]); // weighted: per-kg price
});

test("metro parser skips repeats across pages", () => {
  const seen = new Set();
  assert.equal(parsePage(SAMPLE, seen).length, 8);
  assert.equal(parsePage(SAMPLE, seen).length, 0);
});

test("page urls and entities", () => {
  const q = "?sortOrder=name-asc&filter=%3Aname-asc%3Adeal%3AFlyer+%26+Deals";
  assert.equal(pageUrl("https://www.metro.ca/", 1), `https://www.metro.ca/en/online-grocery/flyer${q}`);
  assert.equal(pageUrl("https://www.metro.ca", 3), `https://www.metro.ca/en/online-grocery/flyer-page-3${q}`);
  assert.equal(lastPage('<a aria-label="go to page 2">2</a><a aria-label="go to page 36">36</a>'), 36);
  assert.equal(lastPage("<p>no pagination</p>"), 1);
  assert.equal(unescapeHtml("Don&#39;t &amp; P&#x16B;r&nbsp;"), "Don't & Pūr ");
});

test("search sorts by unit price and deals by % off", () => {
  const rows = buildRows("Sample Store", parsePage(SAMPLE), {});
  const found = search(rows, "peanut butter");
  assert.ok(!found.some((r) => r.name === "Strawberry Jam"));
  assert.equal(found[0].name, "Smooth Peanut Butter"); // cheapest per 100 g, not lowest sticker price
  const ups = found.map((r) => r.unitPrice);
  assert.deepEqual(ups, [...ups].sort((a, b) => a - b));
  const top = deals(rows);
  assert.equal(top[0].name, "Smooth Peanut Butter");
  assert.ok(Math.abs(top[0].pctOff - 20) < 0.1);
});

test("history flags an outlier on a later run", () => {
  const history = {};
  const pb = { name: "Peanut Butter", brand: "X", price: 5.99, regularPrice: null, size: "1 kg" };
  for (let w = 0; w < 3; w++) buildRows("S", [pb], history, w * 7);
  const [row] = buildRows("S", [{ ...pb, price: 59.9 }], history, 21);
  assert.match(row.flags.join(), /far from median/);
});

test("history keeps one price per week and forgets old items", () => {
  const history = {};
  const pb = { name: "Peanut Butter", brand: "X", price: 5, regularPrice: null, size: "1 kg" };
  for (let i = 0; i < 5; i++) buildRows("S", [pb], history, 7); // fetched five times in one week
  assert.deepEqual(history["x peanut butter 1 kg"], { w: 7, p: [0.5] });
  buildRows("S", [{ ...pb, price: 4 }], history, 14);
  assert.deepEqual(history["x peanut butter 1 kg"].p, [0.5, 0.4]);
  pruneHistory(history, 14 + 12 * 7);
  assert.ok(history["x peanut butter 1 kg"]);
  pruneHistory(history, 15 + 12 * 7);
  assert.deepEqual(history, {});
});

test("search ignores case, accents and plurals", () => {
  const rows = buildRows("S", [
    { name: "Gala Apple", price: 1, size: "1 ea" },
    { name: "Pineapple", price: 4, size: "1 ea" },
    { name: "Crème Fraîche", price: 4, size: "250 ml" },
    { name: "Roma Tomato", price: 1, size: "1 ea" },
    { name: "Strawberry Jam", price: 3, size: "250 ml" },
    { name: "Ben & Jerry's Ice Cream", price: 6, size: "473 ml" },
    { name: "COCA-COLA or PEPSI SOFT DRINKS", price: 4.25, size: "6 x 710 mL" },
  ], {});
  const names = (q) => search(rows, q).map((r) => r.name);
  assert.deepEqual(names("apples"), ["Gala Apple"]);
  assert.deepEqual(names("CREME fraiche"), ["Crème Fraîche"]);
  assert.deepEqual(names("tomatoes"), ["Roma Tomato"]);
  assert.deepEqual(names("strawberries"), ["Strawberry Jam"]);
  assert.deepEqual(names("ben jerry"), ["Ben & Jerry's Ice Cream"]);
  assert.deepEqual(names("coke"), ["COCA-COLA or PEPSI SOFT DRINKS"]);
});

test("a flyer far smaller than last week's looks unpublished, only early in the week", () => {
  const week = 20797;
  const history = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`item ${i}`, { w: week - 7, p: [1] }]));
  history["kept"] = { w: week, p: [1] }; // already priced this week: not last week's count
  assert.equal(lastWeekCount(history, week), 1000);
  const early = new Date(2026, 11, 10, 9); // Thursday 9 a.m., 3 hours after the switch
  assert.equal(flyerNotOut(1, history, week, { now: early }), true);
  assert.equal(flyerNotOut(499, history, week, { now: early }), true);
  assert.equal(flyerNotOut(500, history, week, { now: early }), false); // half of last week's: fine
  assert.equal(flyerNotOut(0, {}, week, { now: early }), true); // empty: not out, even with no history
  assert.equal(flyerNotOut(1, {}, week, { now: early }), false); // nothing to compare with
  assert.equal(flyerNotOut(0, {}, week, { now: new Date(2026, 11, 12, 7) }), false); // later: an empty flyer fails
  const small = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`item ${i}`, { w: week - 7, p: [1] }]));
  assert.equal(flyerNotOut(1, small, week, { now: early }), false); // too small a flyer to judge
  assert.equal(flyerNotOut(1, history, week, { now: new Date(2026, 11, 12, 7) }), false); // two days on: take what comes
});

test("only priced items are compared with last week's priced items", () => {
  const week = 20797;
  const history = Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`item ${i}`, { w: week - 7, p: [1] }]));
  const early = new Date(2026, 11, 10, 9);
  // 300 items, but only 20 with a size: the priced part is what shrank
  assert.equal(flyerNotOut(300, history, week, { now: early, priced: 20 }), true);
  const items = [{ name: "A", price: 2, size: "500 g" }, { name: "A", price: 2, size: "500 g" }, { name: "B", price: 1, size: null }];
  assert.equal(pricedCount(items), 1);
});

test("flyer week ids are a week apart across DST changes, in any time zone", () => {
  // Thursdays 6 a.m. around the November and March changes
  for (const [a, b] of [[new Date(2026, 9, 29, 6), new Date(2026, 10, 5, 6)], [new Date(2027, 2, 11, 6), new Date(2027, 2, 18, 6)]]) {
    assert.equal(flyerWeek(b) - flyerWeek(a), 7);
  }
});

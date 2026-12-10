import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchSobeysFlyer, formatSize, parseSobeysHits, pickSize } from "../lib/sobeys.js";
import { localDay } from "../lib/schedule.js";

// Algolia hits in the shape the Sobeys/FreshCo index returns, trimmed to the fields used.
const NOW = 1796817268;
/** @param {string} source @param {any[][]} rewards @param {string | null} [qty] */
const promo = (source, rewards, qty = "1.00") => ({
  source, startDate: NOW - 100, endDate: NOW + 100,
  promotionCondition: [{ conditionShortDesc: qty ? "QTY" : null, value1Value20: [{ value_1: qty }] }],
  promotionReward: rewards.map(([rewardType, value, member = false]) => ({
    rewardType, membershipLevelText: member ? "YYYYYYYYYYYYYYYY" : "NNNNNNNNNNNNNNNN", value1Value20: [{ value_1: value }],
  })),
});
const hit = (fields) => ({ uom: "EA", numberOfItemsInPack: 1, promotions: [], ...fields });

test("sale price from the customer price, regular from the hit", () => {
  const [item] = parseSobeysHits([hit({ name: "McCain Deep'n Delicious Frozen Cake Marble 510 g", price: 7.49,
    itemAmountValue: "510", itemAmountUnit: "G", pageSlug: "mccain-deep-n-delicious-cake-marble-510-g", promotions: [promo("VKA0", [[4, "5.69"]])] })],
    NOW, "https://www.sobeys.com");
  assert.deepEqual(item, { name: "McCain Deep'n Delicious Frozen Cake Marble 510 g", brand: null, price: 5.69, regularPrice: 7.49, size: "510 g",
    url: "https://www.sobeys.com/products/mccain-deep-n-delicious-cake-marble-510-g", endsAt: localDay(new Date((NOW + 99) * 1000)) });
});

test("the sale's last day, a midnight end counting as the day before; none at the regular price", () => {
  const midnight = new Date(2026, 11, 13).getTime() / 1000; // Sunday into Monday
  const [sale] = parseSobeysHits([hit({ name: "A 1 kg", price: 5, promotions: [{ ...promo("VKA0", [[4, "4.00"]]), endDate: midnight }] })], NOW);
  assert.equal(sale.endsAt, "2026-12-12");
  const [plain] = parseSobeysHits([hit({ name: "B 1 kg", price: 5 })], NOW);
  assert.equal(plain.endsAt, null);
});

test("member price and points are notes", () => {
  const [item] = parseSobeysHits([hit({ name: "Villaggio Sausage Buns 6 x 71 g", price: 4.19, numberOfItemsInPack: 6,
    itemAmountValue: "71", itemAmountUnit: "G",
    promotions: [promo("CMA", [[4, "299.00", true]], null), promo("CMA", [[7, "150.00", true]], null), promo("VKA0", [[4, "3.99"]])] })], NOW);
  assert.deepEqual([item.price, item.regularPrice, item.size, item.offer], [3.99, 4.19, "6 x 71 g", "Member price $2.99 · 150 Scene+ points"]);
});

test("multi-buy is priced per item and notes the deal", () => {
  const [item] = parseSobeysHits([hit({ name: "Lantic Granulated White Sugar 2 kg", price: 3.39, itemAmountValue: "2000", itemAmountUnit: "G",
    promotions: [promo("VKA0", [[4, "5.00"]], "2.00")] })], NOW);
  assert.deepEqual([item.price, item.regularPrice, item.size, item.offer], [2.5, 3.39, "2 kg", "2 for $5.00"]);
});

test("sold by weight: price per kg", () => {
  const [item] = parseSobeysHits([hit({ name: "Zucchini Squash", price: 6.59, uom: "KG", itemAmountValue: "1", itemAmountUnit: "KG",
    promotions: [promo("VKA0", [[5, "4.39"]])] })], NOW);
  assert.deepEqual([item.price, item.regularPrice, item.size], [4.39, 6.59, "/kg"]);
});

test("percent off", () => {
  const [item] = parseSobeysHits([hit({ name: "Kinder Advent Calendar 182 g", price: 14.99, itemAmountValue: "182", itemAmountUnit: "G",
    promotions: [promo("CMA", [[2, "50.00"]], null)] })], NOW);
  assert.equal(item.price, 7.5);
});

test("ignores promotions that aren't running, and repeats", () => {
  const old = { ...promo("VKA0", [[4, "1.00"]]), endDate: NOW - 1 };
  const h = hit({ name: "Pomegranate 1 Count", price: 2.99, itemAmountValue: "1", itemAmountUnit: "EA", promotions: [old] });
  const items = parseSobeysHits([h, h], NOW);
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].price, items[0].regularPrice, items[0].size], [2.99, null, "1 ea"]);
});

test("sizes read the usual way", () => {
  assert.equal(formatSize("2000 G"), "2 kg");
  assert.equal(formatSize("915 G"), "915 g");
  assert.equal(formatSize("1890 ML"), "1.89 L");
  assert.equal(formatSize("12 x 29.58 ML"), "12 x 29.58 mL");
  assert.equal(formatSize("1 UN"), "1 ea");
  assert.equal(formatSize("about 1 kg"), "about 1 kg");
});

test("the size on the product name wins over per-item size fields", () => {
  assert.equal(pickSize("Fuze Iced Tea Lemon 12 x 341 ml (cans)", "12 x 28.417 mL"), "12 x 341 mL");
  assert.equal(pickSize("Grace Malta Malt Beverage 330 ml (bottle)", "330 ea"), "330 mL");
  assert.equal(pickSize("Lindt Lindor Truffles 204 g", "0.204 kg"), "204 g");
  assert.equal(pickSize("Bigga Kola Soft Drink 600 g", "600 mL"), "600 mL"); // the name is wrong here
  assert.equal(pickSize("Chicken Thighs Boneless", "1 ea"), "1 ea");
  assert.equal(pickSize("Saputo Mozzarella 1 kg", null), "1 kg");
  assert.equal(pickSize("Fuze Iced Tea Lemon 1.75 L", "1750 mL"), "1.75 L");
});

test("a Sobeys chain with no store within 25 km is skipped, not read from far away", async () => {
  const pages = {
    "/sitemap/stores/sitemap.xml": "<loc>https://www.freshco.com/stores/freshco-ottawa</loc>",
    "/stores/freshco-ottawa": '<title>Visit FreshCo Ottawa Store</title> set_preferred_store_number=1234 "latitude":"45.42","longitude":"-75.69"',
  };
  const fetch = async (url) => ({ ok: true, status: 200, text: async () => pages[url] ?? "", json: async () => ({}) });
  // Montreal is about 166 km from Ottawa
  const got = await fetchSobeysFlyer("key", [45.5, -73.57], ["montreal"], null, fetch);
  assert.deepEqual(got, { store: null, nearestKm: 166 });
});

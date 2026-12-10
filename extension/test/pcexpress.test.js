import assert from "node:assert/strict";
import { test } from "node:test";
import { formatSize, groceryAisles, parsePcxTiles, productUrl } from "../lib/pcexpress.js";

// Tile fields as fetchPcxFlyer returns them, copied from the sites' flyer pages.
const tile = (fields) => ({ id: "x", brand: null, sale: null, was: null, regular: null, size: null, deal: null, ...fields });

test("sale price, regular price, brand and size", () => {
  const [item] = parsePcxTiles([tile({ brand: "Dr Oetker", title: "Casa di Mama Pepperoni Pizza", sale: "sale: $3.47", was: ", formerly: $4.00", size: "395 g, $0.88/100g", ends: "2026-12-09" })]);
  assert.deepEqual(item, { name: "Casa di Mama Pepperoni Pizza", brand: "Dr Oetker", price: 3.47, regularPrice: 4, size: "395 g", url: null, endsAt: "2026-12-09" });
});

test("regular price only", () => {
  const [item] = parsePcxTiles([tile({ title: "Raspberries Half Pint", regular: "$1.97", size: "170 g, $1.16/100g" })]);
  assert.deepEqual([item.price, item.regularPrice, item.size], [1.97, null, "170 g"]);
});

test("produce by weight uses the per-kg price", () => {
  const [tomato, potato] = parsePcxTiles([
    tile({ title: "Tomato On The Vine Red (1 Bunch)", regular: "about $4.68", size: "$6.59/1kg $2.99/1lb" }),
    tile({ title: "Sweet Potato", sale: "sale: about $1.35", was: ", formerly: $2.07", size: "$2.14/1kg $0.97/1lb" }),
  ]);
  assert.deepEqual([tomato.price, tomato.regularPrice, tomato.size], [6.59, null, "/kg"]);
  assert.deepEqual([potato.price, potato.regularPrice, potato.size], [2.14, 3.28, "/kg"]);
});

test("multipacks", () => {
  const [cola] = parsePcxTiles([tile({ brand: "Pepsi", title: "Cola", sale: "sale: $13.99", was: ", formerly: $15.50", size: "24x355.0 ml, $0.16/100ml" })]);
  assert.equal(cola.size, "24 x 355 mL");
});

test("sizes read the usual way", () => {
  assert.equal(formatSize("1.89 l"), "1.89 L");
  assert.equal(formatSize("6x1.0 ea"), "6 x 1 ea");
  assert.equal(formatSize("1.4 kg"), "1.4 kg");
  assert.equal(formatSize("28 g"), "28 g");
});

test("skips tiles without a title or price", () => {
  assert.deepEqual(parsePcxTiles([tile({ title: "", regular: "$1.00" }), tile({ title: "Mystery" })]), []);
});

test("multi-buy and limit deals", () => {
  const [chips, cola, bacon] = parsePcxTiles([
    tile({ title: "Nacho Cheese Tortilla Chips", regular: "$4.49", size: "235 g, $1.91/100g", deal: "2 FOR $8.00" }),
    tile({ title: "Cola Bottle", regular: "$4.29", size: "2 l, $0.21/100ml", deal: "$3.50 MIN 2" }),
    tile({ title: "Hickory Smoked Bacon", regular: "$7.00", size: "375 g, $2.05/100g", deal: "Limit 4, after limit $7.69" }),
  ]);
  assert.deepEqual([chips.price, chips.regularPrice, chips.offer], [4, 4.49, "2 for $8.00"]);
  assert.deepEqual([cola.price, cola.regularPrice, cola.offer], [3.5, 4.29, "when you buy 2"]);
  assert.deepEqual([bacon.price, bacon.regularPrice, bacon.offer], [7, 7.69, "limit 4"]);
});

test("links to the product page on the banner's site", () => {
  const [item] = parsePcxTiles([tile({ title: "English Cucumber", regular: "$2.75", size: "1 ea, $2.75/1ea", link: "/english-cucumber/p/20070132001_EA" })], "https://www.loblaws.ca");
  assert.equal(item.url, "https://www.loblaws.ca/english-cucumber/p/20070132001_EA");
});

test("reads the grocery aisles only, or everything without an aisle filter", () => {
  const groups = [{ code: "category", values: [
    { code: "1", name: "Food", count: 2479 }, { code: "2", name: "Home & Kitchen", count: 1880 },
    { code: "3", name: "Baby", count: 174 }, { code: "4", name: "Pet Food & Supplies", count: 45 },
    { code: "5", name: "Toys, Games & Party Supplies", count: 543 }, { code: "6", name: "Household Supplies", count: 371 },
    { code: "7", name: "Personal Care & Beauty", count: 2016 },
  ] }];
  assert.deepEqual(groceryAisles(groups), ["1", "3", "4", "6"]);
  assert.deepEqual(groceryAisles([]), [null]);
  assert.deepEqual(groceryAisles(undefined), [null]);
  assert.deepEqual(groceryAisles([{ code: "category", values: [{ code: "2", name: "Home & Kitchen", count: 3 }] }]), [null]);
});

test("product links stay on the store's site", () => {
  const origin = "https://www.nofrills.ca";
  assert.equal(productUrl(origin, "/en/milk/p/123_EA"), "https://www.nofrills.ca/en/milk/p/123_EA");
  assert.equal(productUrl(origin, ".evil.example/x"), null);
  assert.equal(productUrl(origin, "@evil.example/x"), null);
  assert.equal(productUrl(origin, "//evil.example/x"), null);
  assert.equal(productUrl(origin, null), null);
  assert.equal(productUrl(null, "/en/milk/p/123_EA"), null);
});

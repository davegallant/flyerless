import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFarmBoyPage, parseStoreMenu, specialsUrl } from "../lib/farmboy.js";
import { specialsEnd } from "../lib/farmboy.js";

// Markup copied from farmboy.ca's weekly specials list.
const li = (inner) => `<li role="listitem" aria-labelledby="category-x">${inner}</li>`;
const PAGE = `<select><option value="">Choose a store</option><option value="20" data-is-version-2="false" >Masonville</option>
<option value="7" data-is-version-2="true" >Kingston</option></select><ul>` +
  li(`<span class="product-details"><span class="name">Farm Boy Butter Tarts</span><span class="sub-text">all varieties</span><span class="size">408 g - 510 g</span><span class="per-text">pkg of 6 regular, or pkg of 12 mini</span></span><span class="pricing"><span class="price">$7.99</span><span class="price-tag"> / pkg</span></span>`) +
  li(`<span class="product-details"><span class="name">Gran Moravia Hard Cheese Wedge<span>, product of Czech Republic</span></span><span class="size">200 g</span></span><span class="pricing"><span class="price">$7.99</span><span class="price-tag"> / ea</span></span>`) +
  li(`<span class="product-details"><span class="name">Alexis de Portneuf La Sauvagine</span><span class="size">800 g</span><span class="per-text">Cut fresh in store</span></span><span class="pricing"><span class="price">$5.99</span><span class="price-tag"> / 100g</span></span>`) +
  li(`<span class="product-details"><span class="name">Chicken Thighs</span></span><span class="pricing"><span class="price">$3.99</span><span class="price-tag"> / lb</span></span>`) +
  li(`<span class="product-details"><span class="name">Tre Stelle Mozzarella ball</span><span class="size">340 g</span><span class="per-text">Mozzarella Balls: $7.49, Lactose Free: $8.99</span></span><span class="pricing"><span class="price">$8.99</span><span class="price-tag"> / ea</span></span>`) +
  "</ul>";

test("store menu with each store's flyer region", () => {
  assert.deepEqual(parseStoreMenu(PAGE), [
    { name: "Masonville", region: "Flyer Version 1" },
    { name: "Kingston", region: "Flyer Version 2" },
  ]);
  assert.equal(specialsUrl("Masonville", "Flyer Version 1"),
    "https://www.farmboy.ca/weekly-flyer-specials/simple-flyer/?region=Flyer%20Version%201&store=Masonville&preview=false");
});

test("specials: names, sizes, and weight prices per kg", () => {
  const [tarts, cheese, sauvagine, chicken, mozza] = parseFarmBoyPage(PAGE);
  assert.deepEqual(tarts, { name: "Farm Boy Butter Tarts, all varieties", brand: null, price: 7.99, regularPrice: null, size: "408 g - 510 g" });
  assert.equal(cheese.name, "Gran Moravia Hard Cheese Wedge");
  assert.deepEqual([sauvagine.price, sauvagine.size], [59.9, "/kg"]);
  assert.deepEqual([chicken.price, chicken.size], [8.8, "/kg"]);
  assert.equal(mozza.offer, "Mozzarella Balls: $7.49, Lactose Free: $8.99");
});

test("multi-buys per item, and counts as sizes", () => {
  const page = li(`<span class="product-details"><span class="name"> Large Avocados<span>, product of Mexico</span></span></span><span class="pricing"><span class="multiple">4 / </span><span class="price">$5.00</span><span class="price-tag"> / ea</span><span class="extra-price">($1.25</span><span class="extra-price-tag"> / ea)</span></span>`) +
    li(`<span class="product-details"><span class="name">Burnbrae Farms Naturegg Omega 3 Eggs</span><span class="sub-text">Canada grade A, select varieties</span><span class="per-text">pkg of 12</span></span><span class="pricing"><span class="price">$5.79</span><span class="price-tag"> / pkg</span></span>`) +
    li(`<span class="product-details"><span class="name">Premium Ecuadorian Roses</span><span class="sub-text">1 dozen</span></span><span class="pricing"><span class="price">$20.00</span><span class="price-tag"> / ea</span></span>`) +
    li(`<span class="product-details"><span class="name">Ontario-Grown Tulips</span><span class="size">10 stem</span></span><span class="pricing"><span class="price">$9.99</span><span class="price-tag"> / ea</span></span>`) +
    li(`<span class="product-details"><span class="name">Tree Ripened Baby Papaya<span>, product of Brazil</span></span></span><span class="pricing"><span class="price">$3.99</span><span class="price-tag"> / ea</span></span>`);
  const [avocado, eggs, roses, tulips, papaya] = parseFarmBoyPage(page);
  assert.deepEqual([avocado.name, avocado.price, avocado.size, avocado.offer], ["Large Avocados", 1.25, "1 ea", "4 for $5.00"]);
  assert.equal(eggs.size, "12 ea");
  assert.equal(roses.size, "12 ea");
  assert.equal(tulips.size, "10 ea");
  assert.equal(papaya.size, "1 ea");
});

test("the specials' last day", () => {
  assert.equal(specialsEnd("<h2>Valid December 3rd to December 9th, 2026</h2>"), "2026-12-09");
  assert.equal(specialsEnd("<h2>Valid December 31st, 2026 to January 6th, 2027</h2>"), "2027-01-06");
  assert.equal(specialsEnd("<h2>Weekly specials</h2>"), null);
});

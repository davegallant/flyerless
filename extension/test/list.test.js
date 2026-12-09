import assert from "node:assert/strict";
import { test } from "node:test";
import { groupList, listId, listText, toggle } from "../lib/list.js";

const pb = { store: "Metro", brand: "Kraft", name: "Peanut Butter", size: "1 kg", price: 5.99, regularPrice: 7.99, unitPrice: 0.599, unitLabel: "/100g", flags: [] };
const pork = { store: "Food Basics", name: "Pork Loin", size: "/kg", price: 4.39, unitPrice: 0.439, unitLabel: "/100g", flags: [] };

test("clipping adds a copy of the row, clipping again removes it", () => {
  let list = toggle([], pb, 1);
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], { id: "Metro|kraft peanut butter 1 kg", addedAt: 1, done: false, store: "Metro", brand: "Kraft",
    name: "Peanut Butter", size: "1 kg", price: 5.99, regularPrice: 7.99, unitPrice: 0.599, unitLabel: "/100g" });
  list = toggle(list, { ...pb, price: 4.99 });
  assert.deepEqual(list, []);
});

test("grouped by store with current prices, totals leave out ticked items", () => {
  const list = [...toggle(toggle([], pb, 1), pork, 2)];
  list[1].done = true;
  const now = [{ ...pb, price: 4.99 }]; // still on sale, cheaper this week; the pork's flyer ended
  const { groups, total } = groupList(list, now);
  assert.deepEqual(groups.map((g) => g.store), ["Food Basics", "Metro"]);
  assert.equal(groups[1].items[0].price, 4.99);
  assert.equal(groups[1].items[0].ended, false);
  assert.equal(groups[0].items[0].ended, true);
  assert.equal(groups[0].total, 0);
  assert.equal(total, 4.99);
  list[1].done = false;
  const again = groupList(list, now);
  assert.equal(again.total, 4.99); // the pork is sold by weight: counted, not added
  assert.equal(again.byWeight, 1);
});

test("as text, with each item's link under it", () => {
  const linked = toggle([], { ...pb, url: "https://www.metro.ca/p/123" }, 1);
  assert.equal(listText(groupList(linked, [])), "Metro\n- Kraft Peanut Butter (1 kg) $5.99\n  https://www.metro.ca/p/123");

  const list = toggle(toggle([], pb, 1), { ...pork, offer: "2 for $8.00" }, 2);
  assert.equal(listText(groupList(list, [])), "Food Basics\n- Pork Loin $4.39/kg, 2 for $8.00\n\nMetro\n- Kraft Peanut Butter (1 kg) $5.99");
  list[0].done = true;
  assert.equal(listText(groupList(list, [])), "Food Basics\n- Pork Loin $4.39/kg, 2 for $8.00");
});

test("the same item at another store is another entry", () => {
  assert.notEqual(listId(pb), listId({ ...pb, store: "Food Basics" }));
});

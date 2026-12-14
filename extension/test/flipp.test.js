import assert from "node:assert/strict";
import { test } from "node:test";
import { flyerItemIds, flyersUrl, parseFlippItem, pickFlyer, sizeIn, sizeInName, uniqueItems } from "../lib/flipp.js";
import { jitter, JITTER_MAX_MS, JITTER_MIN_MS } from "../lib/polite.js";

// shapes and values as backflipp.wishabi.com answered on 2026-12-09
const flyers = [
  { id: 8257393, merchant: "Walmart", name: "Flyer", valid_from: "2026-12-10T00:00:00-05:00", valid_to: "2026-12-16T23:59:59-05:00" },
  { id: 8249527, merchant: "Walmart", name: "Flyer", valid_from: "2026-12-03T00:00:00-05:00", valid_to: "2026-12-09T23:59:59-05:00" },
  { id: 8156638, merchant: "Walmart", name: "Toy Shop", valid_from: "2026-10-15T00:00:00-04:00", valid_to: "2026-12-23T23:59:59-05:00" },
  { id: 1, merchant: "Metro", name: "Flyer", valid_from: "2026-12-03T00:00:00-05:00", valid_to: "2026-12-09T23:59:59-05:00" },
];

test("only the postal area goes to Flipp", () => {
  assert.equal(flyersUrl("N6A"), "https://backflipp.wishabi.com/flipp/flyers?locale=en&postal_code=N6A0A0");
});

test("the weekly flyer running now, not catalogues or next week's", () => {
  assert.equal(pickFlyer(flyers, "Walmart", new Date("2026-12-09T12:00:00-05:00"))?.id, 8249527);
  assert.equal(pickFlyer(flyers, "Walmart", new Date("2026-12-10T08:00:00-05:00"))?.id, 8257393);
  assert.equal(pickFlyer(flyers, "Walmart", new Date("2027-01-01T00:00:00-05:00")), null);
});

test("flyer items: priced products only, once each", () => {
  const flyer = { items: [
    { id: 1, display_type: 1, price: "2.44" },
    { id: 2, display_type: 5, price: "" }, // "Banner - Delivery"
    { id: 3, display_type: 1, price: "" },
    { id: 1, display_type: 1, price: "2.44" },
  ] };
  assert.deepEqual(flyerItemIds(flyer), [1]);
});

test("sizes from descriptions", () => {
  assert.equal(sizeIn("Each. Salted or unsalted. 454 g.\n#30303114."), "454 g");
  assert.equal(sizeIn("Each. Selected varieties. 16 x 100 g.\n#50234283\n."), "16 x 100 g");
  assert.equal(sizeIn("Each. Selected varieties. 3.85 L. #51069421."), "3.85 L");
  assert.equal(sizeIn("Each. Selected varieties. 6 x 320 mL.\n#51214371."), "6 x 320 mL");
  assert.equal(sizeIn("Bag. Product of Ontario.\nCanada No. 1. 1.36 kg.\n#30010381."), "1.36 kg");
  // no single size: a choice, sizes that vary, per roll of an unknown count, none at all
  assert.equal(sizeIn("900 g or 1.29 kg\n12-pack. Selected flavours. #30226714."), null);
  assert.equal(sizeIn("2.5 kg Each. Selected varieties and sizes.\n#50380249."), null);
  assert.equal(sizeIn("Pack. 128 sheets per roll.\n#50757655."), null);
  assert.equal(sizeIn("Each. #51067892/110837."), null);
  assert.equal(sizeIn("Each.\n24 - 100 sheets.\n#51135536/7."), null);
  assert.equal(sizeIn("KitchenAid 4.5-l stand mixer"), null);
});

test("an item with its size, regular price and product page", () => {
  const item = {
    name: "Great Value butter", brand: "Great Value", current_price: "4.97", dollars_off: 0.99,
    description: "Each. Salted or unsalted. 454 g.\n#30303114.", sale_story: "Rollback",
    valid_to: "2026-12-09T23:59:59-05:00",
    ttm_url: "https://www.walmart.ca/en/ip/6000200238003?cmpid=DF_CA_80880&utm_campaign=grocery",
  };
  assert.deepEqual(parseFlippItem(item), {
    name: "Great Value butter", brand: null, price: 4.97, regularPrice: 5.96, size: "454 g",
    url: "https://www.walmart.ca/en/ip/6000200238003", offer: "Rollback", endsAt: "2026-12-09",
  });
});

test("items without a grocery size are left out", () => {
  assert.equal(parseFlippItem({ name: "Vivobook 14\" laptop", current_price: "449.98", description: "Each. #50970952." }), null);
  assert.equal(parseFlippItem({ name: "Great Value butter", current_price: "", description: "454 g" }), null);
});

test("a product shown twice is listed once", () => {
  const butter = { name: "Great Value butter", brand: null, price: 4.97, regularPrice: 5.96, size: "454 g" };
  assert.deepEqual(uniqueItems([butter, { ...butter }, { ...butter, price: 3.97 }]).map((i) => i.price), [4.97, 3.97]);
});

test("jitter stays within its bounds", () => {
  assert.equal(jitter(() => 0), JITTER_MIN_MS);
  assert.equal(jitter(() => 1), JITTER_MAX_MS);
  for (let i = 0; i < 100; i++) {
    const ms = jitter();
    assert.ok(ms >= JITTER_MIN_MS && ms <= JITTER_MAX_MS, `got ${ms}`);
  }
});

// Shoppers Drug Mart's weekend Coke deal, as backflipp.wishabi.com answered on 2026-12-13
const weekendCoke = {
  name: "COCA-COLA or PEPSI BEVERAGES", current_price: "7.0", pre_price_text: "2/",
  price_text: "or 3.99 each, SATURDAY DECEMBER 12 & SUNDAY, DECEMBER 13 ONLY!",
  description: "6 x 710mL\nSelected Types \n\nMIX & MATCH", disclaimer_text: "Limit 4",
  valid_from: "2026-12-12T00:00:00-05:00", valid_to: "2026-12-13T23:59:59-05:00",
  flyer_valid_from: "2026-12-12T00:00:00-05:00", flyer_valid_to: "2026-12-17T23:59:59-05:00",
};

test("a multi-buy is priced per item, with the single price as the regular one", () => {
  assert.deepEqual(parseFlippItem(weekendCoke), {
    name: "COCA-COLA or PEPSI BEVERAGES", brand: null, price: 3.5, regularPrice: 3.99,
    size: "6 x 710 mL", url: null, offer: "2 for $7.00", endsAt: "2026-12-13",
  });
});

test("a deal starting after the flyer does keeps its first day", () => {
  const later = { ...weekendCoke, valid_from: "2026-12-19T00:00:00-05:00", valid_to: "2026-12-20T23:59:59-05:00", flyer_valid_from: "2026-12-17T00:00:00-05:00" };
  assert.equal(parseFlippItem(later)?.startsAt, "2026-12-19");
  assert.equal(parseFlippItem(later)?.endsAt, "2026-12-20");
  assert.equal(parseFlippItem({ ...weekendCoke, pre_price_text: "", price_text: " each ", current_price: "3.19", description: "2L\nSelected Types" })?.price, 3.19);
});

test("Shoppers' weekly flyer, not its catalogue or event flyers", () => {
  const shoppers = [
    { id: 8258412, merchant: "Shoppers Drug Mart", name: "Flyer", valid_from: "2026-12-12T00:00:00-05:00", valid_to: "2026-12-17T23:59:59-05:00" },
    { id: 8255102, merchant: "Shoppers Drug Mart", name: "Catalogue", valid_from: "2026-12-12T00:00:00-05:00", valid_to: "2026-12-24T23:59:59-05:00" },
    { id: 8265352, merchant: "Shoppers Drug Mart", name: "Event", valid_from: "2026-12-11T00:00:00-05:00", valid_to: "2026-12-16T23:59:59-05:00" },
  ];
  assert.equal(pickFlyer(shoppers, "Shoppers Drug Mart", new Date("2026-12-13T12:00:00-05:00"))?.id, 8258412);
});

test("a size in the name only when it's the whole item's", () => {
  assert.equal(sizeInName("PC Salsa 650ML"), "650 mL");
  assert.equal(sizeInName("WONDER WHITE or WHOLE WHEAT BREAD 675g"), "675 g");
  // one of the products' sizes, a size mid-name, a phone's "5G", a set
  assert.equal(sizeInName("McCAIN SUPERFRIES (650g) or PILSBURY TOASTER STRUDEL (6's)"), null);
  assert.equal(sizeInName("BLACKBERRIES (170g), FARMER'S MARKET AVOCADOS (5's)"), null);
  assert.equal(sizeInName("MAGNAVOX 4L TOUCHSCREEN AIR FRYER or 2-IN-1 PORTABLE ESPRESSO COFFEE MAKER"), null);
  assert.equal(sizeInName("Your Fresh Market™ carrots 1.36 kg or celery stalks"), null);
  assert.equal(sizeInName("Google Pixel 10 5G Smartphone"), null);
  assert.equal(sizeInName("PHILOSOPHY BODY & HAIR FRAGRANCE MIST DISCOVERY SET Contains: Vanilla Hug and Coconut Rush Body Mist 30mL."), null);
});

test("no size from the name when the description says sizes vary", () => {
  assert.equal(parseFlippItem({ name: "PC Salsa 650ML", current_price: "3.50", description: "Selected Types & Sizes" }), null);
  assert.equal(parseFlippItem({ name: "PC Salsa 650ML", current_price: "3.50", description: "Selected Types" })?.size, "650 mL");
});

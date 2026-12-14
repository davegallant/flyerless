// The stores Flyerless reads. Their definitions always come from here; storage keeps only the
// user's on/off choice for each (see lib/sync.js). No browser APIs here.

/** @type {import("./types.js").Store[]} */
export const STORES = [
  // `provinces` limits a store to the provinces it serves. Metro's sites pick the flyer by
  // cookie, not distance; the Atlantic banners just have no stores anywhere else.
  { id: "metro", name: "Metro", kind: "metro", site: "metro", provinces: ["ON", "QC"], enabled: true },
  { id: "foodbasics", name: "Food Basics", kind: "metro", site: "foodbasics", provinces: ["ON"], enabled: true },
  { id: "superc", name: "Super C", kind: "metro", site: "superc", provinces: ["QC"], enabled: true },
  // Akamai blocks scripted requests to these sites' pages; they're read from their APIs.
  { id: "nofrills", name: "No Frills", kind: "pcexpress", banner: "nofrills", enabled: true },
  { id: "superstore", name: "Superstore", kind: "pcexpress", banner: "superstore", enabled: true },
  { id: "loblaws", name: "Loblaws", kind: "pcexpress", banner: "loblaw", enabled: true },
  { id: "zehrs", name: "Zehrs", kind: "pcexpress", banner: "zehrs", enabled: true },
  { id: "atlanticsuperstore", name: "Atlantic Superstore", kind: "pcexpress", banner: "rass", provinces: ["NS", "NB", "PE"], enabled: true },
  { id: "dominion", name: "Dominion", kind: "pcexpress", banner: "dominion", provinces: ["NL"], enabled: true },
  { id: "independent", name: "Your Independent Grocer", kind: "pcexpress", banner: "independent", enabled: true },
  { id: "maxi", name: "Maxi", kind: "pcexpress", banner: "maxi", provinces: ["QC", "NB"], enabled: true },
  { id: "provigo", name: "Provigo", kind: "pcexpress", banner: "provigo", provinces: ["QC"], enabled: true },
  // Finding the nearest store reads every store page when none is in town, so the regional
  // Sobeys chains skip the provinces they have no stores in.
  { id: "freshco", name: "FreshCo", kind: "sobeys", site: "freshco", provinces: ["ON", "MB", "SK", "AB", "BC"], enabled: true },
  { id: "sobeys", name: "Sobeys", kind: "sobeys", site: "sobeys", enabled: true },
  { id: "safeway", name: "Safeway", kind: "sobeys", site: "safeway", provinces: ["BC", "AB", "SK", "MB"], enabled: true },
  { id: "thrifty", name: "Thrifty Foods", kind: "sobeys", site: "thrifty", provinces: ["BC"], enabled: true },
  // Farm Boy's site answers ordinary requests; read directly, 10 s apart as it asks.
  { id: "farmboy", name: "Farm Boy", kind: "farmboy", enabled: true },
  // walmart.ca answers scripts with a CAPTCHA; its flyer comes from Flipp's app API.
  { id: "walmart", name: "Walmart", kind: "flipp", merchant: "Walmart", enabled: true },
  // shoppersdrugmart.ca answers scripts with 403; Quebec's stores are Pharmaprix, a different
  // merchant on Flipp, so there it finds no flyer and is skipped.
  { id: "shoppers", name: "Shoppers Drug Mart", kind: "flipp", merchant: "Shoppers Drug Mart", enabled: true },
  // gianttiger.com rate-limits scripts after a couple of requests; Flipp has its weekly flyer
  // (Wednesday to Tuesday). No stores in BC, where it finds no flyer and is skipped.
  { id: "gianttiger", name: "Giant Tiger", kind: "flipp", merchant: "Giant Tiger", enabled: true },
];

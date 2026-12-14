# Changelog

## Unreleased

- New store: Giant Tiger (outside BC), from Flipp. Flipp carries two pages of its flyer, so
  it's about 10 items a week.
- Flipp flyers: produce in bags sized in pounds ("5 lb russet potatoes") is kept.
- Top deals filtered to stores with no regular prices this week (Farm Boy, or a Loblaw-owned
  chain whose flyer came from Flipp) lists all their items by unit price instead of "No
  discounts found".

## 0.3.0 - 2026-12-13

- New store: Shoppers Drug Mart (outside Quebec), from Flipp. Only its groceries and household
  items with one size are kept, about 50 a week. Weekend-only deals show on their days.
- Multi-buys from Flipp ("2 for $7") are priced per item, and deals that start partway through
  the flyer stay hidden until they start.
- When a Loblaw-owned chain (No Frills, Loblaws, Zehrs and the others) has no flyer on its own
  site, its printed flyer comes from Flipp instead, for your postal area. No Frills and Loblaws
  had none from December 10.
- Flipp flyers: meat and produce priced per pound are read per kg, PC Optimum members' prices
  say so, and a choice of sizes ("650/900 g") no longer passes as one size.
- Walmart no longer takes a size from mid-name ("5G" phones, "carrots 1.36 kg or celery").
- Searching "coke" also finds Coca-Cola.

## 0.2.0 - 2026-12-13

- Your postal code, store choices and grocery list sync to your other computers through the
  browser's sync. Each list item syncs on its own, so changes made on two computers both stay.
  In Brave, turn on Extensions in Sync settings. Settings and the list from 0.1.0 move over on
  their own.
- When a store's new flyer comes back nearly empty on Thursday (it isn't out yet), the earlier
  one is kept and the store is tried again every hour, instead of showing a few items all week.
- Chains with no store within 25 km are skipped: FreshCo used to show a far-away store's flyer
  in Quebec and Atlantic Canada.
- Starting the browser no longer fetches every flyer twice, and a site that stops answering no
  longer holds up the update.
- Product links that would lead off the store's site are dropped. Needs Chrome 130 or later.
- New stores: Atlantic Superstore (Nova Scotia, New Brunswick, PEI), Dominion (Newfoundland and
  Labrador), Your Independent Grocer (across Canada), Maxi and Provigo (Quebec), Safeway (BC to
  Manitoba) and Thrifty Foods (BC).

## 0.1.0 - 2026-12-10

First store release.

- Search this week's flyers from Metro, Food Basics, Super C, No Frills, Real Canadian Superstore,
  Loblaws, Zehrs, FreshCo, Sobeys, Farm Boy and Walmart, ranked by unit price.
- Sort by unit price, store or price, in either direction. An arrow shows the current direction.
- Stores are picked by postal code: the nearest store for each chain, and Metro, Food Basics and
  Super C only in the provinces they serve.
- The postal code is checked when entered and shows a ✓ once saved. Nothing is fetched without one.
  The first one entered starts fetching the flyers.
- Flyers refresh on Thursday mornings, when stores switch to the new week.
- Grocery list with totals by store, ticking off and copy as text.
- Every request to a store waits a small random time first.
- Runs in Firefox 143+ and LibreWolf as well as Chrome and Brave. Firefox asks for access to the
  store sites first.

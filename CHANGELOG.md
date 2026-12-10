# Changelog

## 0.1.0 - Unreleased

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

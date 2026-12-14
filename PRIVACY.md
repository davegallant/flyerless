# Privacy policy

Flyerless has no server and no account. Everything it stores stays in your browser.

## What it stores

In your browser's extension storage (`chrome.storage.local`), on your computer only:

- the nearest store it found for each chain;
- this week's flyer items, and up to 12 weeks of earlier prices, used to spot misread prices.

In your browser's synced extension storage (`chrome.storage.sync`):

- your postal code;
- which stores you turned on or off;
- your grocery list.

If you use your browser's sync (Chrome with your Google account, or a Brave Sync chain with
Extensions turned on), the browser copies the synced items to your other computers through its
sync service, under that service's terms. Flyerless has no server of its own; with sync off, they
stay on your computer.

**Delete all data** in the settings erases the flyers, prices and your list (on every computer);
removing the extension erases everything.

## What leaves your browser

To get the flyers, Flyerless asks the grocery stores' websites and Flipp (the flyer service
that carries Walmart's, Shoppers Drug Mart's and Giant Tiger's flyers) for this week's flyer items. Those requests carry:

- **Flipp:** the first three characters of your postal code (the postal area), to find the
  Walmart, Shoppers Drug Mart and Giant Tiger flyers for your area, and a Loblaw-owned chain's flyer when
  that chain's own site has none. Your full postal code is never sent anywhere.
- **Sobeys, FreshCo, Safeway, Thrifty Foods, No Frills, Real Canadian Superstore, Loblaws, Zehrs,
  Your Independent Grocer, Atlantic Superstore, Dominion, Maxi, Provigo and Farm Boy:** the
  store nearest you, which Flyerless works out in your browser from the stores' public store
  lists. To find it, Flyerless may read the store pages named after your town. The Sobeys-owned
  chains' product search (Sobeys, FreshCo, Safeway, Thrifty Foods) runs on Algolia, a search service, which also receives that store.
- **Metro, Food Basics and Super C:** nothing about your location. Your browser sends its usual
  cookies for those sites, so they show the store you picked there.

Like any website visit, those sites see your IP address. Their own privacy policies apply to
what they receive.

Flyerless collects no analytics, has no ads, and sells or shares nothing. The developer receives
no data at all.

## Contact

Questions: open an issue at https://github.com/davegallant/flyerless/issues.

Last updated: 2026-12-10.

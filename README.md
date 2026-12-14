<h1 align="center"><img src="docs/logo.svg" width="640" alt="Flyerless"></h1>

Find grocery deals faster. Flyerless shows this week's flyers from the stores near you in one
searchable list, ranked by **unit price** (per 100 g, per 100 mL, per item) rather than sticker
price, so you can see which deal is really cheapest.

<img src="docs/screenshot.png" width="800" alt="Flyerless searching for coffee: results from seven stores, cheapest per 100 g first">

It's a browser extension for Chrome and Firefox. There's no server and no account; everything
stays in your browser.

**Stores:** Metro, Food Basics, Super C, Maxi, Provigo, No Frills, Real Canadian Superstore,
Loblaws, Zehrs, Your Independent Grocer, Atlantic Superstore, Dominion, Sobeys, FreshCo, Safeway,
Thrifty Foods, Farm Boy, Walmart, Shoppers Drug Mart and Giant Tiger. You get the ones near your postal code.

## Install

- **Chrome:** [Flyerless on the Chrome Web Store](https://chromewebstore.google.com/detail/flyerless/mlfakadcgjmlkcpckbbnpijhcambkago).
- **Firefox:** [Flyerless on Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/flyerless/).

Both update themselves.

### From source

To run the latest code, load it from a copy of this repository. Clone it first:
`git clone https://github.com/davegallant/flyerless`.

**Chrome:**

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and choose the `extension/` folder inside the clone. On macOS, in the
   file dialog, `Cmd+Shift+G` lets you paste the path.
3. Pin Flyerless from the puzzle-piece menu, and click it to open the app.

The extension runs from that folder. After a `git pull`, click the reload arrow on its card in
`chrome://extensions`.

**Firefox:** open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and
choose `extension/manifest.json`. Firefox removes it when it closes.

**Just trying it out?** `just chrome` and `just firefox` start the browser with the extension
loaded from this folder, in a separate profile, and open the app. Your own profile is untouched.
`just chrome` needs a Chromium-based browser (set `BROWSER_BIN` to pick one); recent Chrome
versions may refuse to load the extension this way, so use the steps above there.

## First run

The app asks for your postal code (also in the settings, the gear at the top), then press
**Update flyers**. Nothing is fetched until you enter one. A
full update of every store takes about 20 seconds and runs in the background. After that, flyers
refresh on their own every Thursday, when stores switch to the new week.

## Searching and sorting

- Type to search. `/` jumps to the search box and `Esc` clears it.
- Sort by unit price, store or price.
- Click a store's chip to hide or show that store.
- With nothing typed, the app lists the week's biggest discounts.
- Item names link to the product on the store's website.

## Grocery list

- Press **+** next to an item to add it to your list.
- Press **List** to see your items grouped by store, with totals. Items sold by weight are counted,
  not added up.
- Tick items off as you shop.
- **Copy as text** copies the list, with links, so you can paste it into a note or message.
- Items stay on your list after their flyer ends, marked as no longer in the flyer.

## Unit prices and price checks

Flyerless reads package sizes such as `500 g`, `1,5 kg`, `2 x 375 mL`, `12 un`, `/lb` and `/kg`
and works out the cost per 100 g, per 100 mL, per 100 sheets (toilet paper, paper towels), per
metre (foil, wraps) or per item. Multi-buys like "2 for $8" are priced per item, and vitamins
such as "60 x 10 mg" are priced per tablet.

Items with a suspicious price are marked **check price**: a price of zero, a price over $500, or
a price far from the store's usual price for that item. This catches misreads such as $59.90 for
$5.99.

## Your data

- Everything is stored in your browser. Nothing is sent to a server of ours.
- Your postal code, store choices and grocery list follow you to your other computers through your
  browser's own sync, if it's on. Flyers and past prices (used to flag suspicious prices) stay on
  each computer, which fetches its own.
- Your postal code stays in the browser. It's used only to find your nearest store.
- **Export JSON** in the settings saves a copy of your data.
- Details are in the [privacy policy](PRIVACY.md).

## Where the flyers come from

- Metro, Food Basics and Super C are read straight from their websites.
- The Sobeys-owned chains (Sobeys, FreshCo, Safeway, Thrifty Foods) and the Loblaw-owned ones
  (all the others above but Metro, Food Basics, Super C, Farm Boy, Walmart, Shoppers Drug Mart and Giant Tiger) block ordinary
  requests, so the extension loads their flyer data through a hidden frame on each site.
- Farm Boy publishes a plain specials list for each store, which the extension reads directly.
- Walmart's, Shoppers Drug Mart's and Giant Tiger's flyers come from Flipp, the flyer app, which gets them from
  the stores. Only groceries and household items with a size are kept: the flyers' toys,
  electronics, clothes and beauty products are left out.
- When a Loblaw-owned chain's site has no flyer (No Frills and Loblaws had none for a week in
  December 2026), its printed flyer comes from Flipp instead: fewer items, for your area rather
  than your store. The site is tried again each hour early in the week.
- Every request waits a small random time first, so they don't go out in bursts.

Store websites and their data services aren't public interfaces, so a site change can stop one
store from updating until its reader is fixed. For the technical details, see
[AGENTS.md](AGENTS.md).

## Development

```
extension/
  manifest.json     extension manifest (Manifest V3)
  background.js     service worker: stores, updates, schedule, saving
  frames.js         hidden frames for sites that only answer their own pages
  offscreen.js      runs them in Chrome (Firefox's background page runs them itself)
  content/relay.js  makes those requests from inside a site's frame
  app.html/.js/.css the app page
  lib/              parsers and logic (metro, pcexpress, sobeys, farmboy, flipp, units,
                    validate, catalog, list, geo, schedule, polite), plus types and storage
  data/             postal area centres (GeoNames, CC BY 4.0) and Farm Boy store areas
  scripts/          rebuilds data/farmboy-stores.json
  test/             tests (node --test)
```

The extension is plain JavaScript with no build step, so the `extension/` folder loads as-is.
Types are checked with TypeScript (`tsc`) using JSDoc comments; this only reads the code.

- `just setup` installs the development tools (`npm install`).
- `just test` runs the tests and the type check.
- `just lint` checks the store package with Firefox's add-on linter.
- `just build` makes the store package, `web-ext-artifacts/flyerless-<version>.zip`.
- `just screenshot` retakes `docs/screenshot.png` with sample items in a headless browser. Pass a
  search term to show a different search: `just screenshot butter`.
- After changing code, re-run `just chrome`, or reload the extension in `chrome://extensions`.
  Restarting the browser can keep running the old service worker.
- `just firefox` runs it in Firefox in a temporary profile that reloads on edits.

## Releasing

1. Bump `version` in `extension/manifest.json` and add a matching `## <version> - <date>` section
   to `CHANGELOG.md`.
2. Commit, then tag and push: `git tag v<version> && git push origin v<version>`.

The publish workflow tests and builds the package, uploads it to the Chrome Web Store and Firefox
Add-ons (each only if its secrets are set), and creates a GitHub release with the changelog
section as notes.

Both stores' secrets are set (`CWS_*` for the Chrome Web Store, `AMO_JWT_*` for Firefox
Add-ons). `scripts/store-secrets.sh` walks through making them again (a new Mozilla API key, a
Google OAuth client and refresh token) and sets them in this repo and rfd-enhancement-suite; it
keeps a copy in `~/.config/extension-publishing.env`. The **Check store credentials** workflow
(run by hand) confirms both stores accept what's in GitHub, without uploading anything.

- **Chrome Web Store:** [listed](https://chromewebstore.google.com/detail/flyerless/mlfakadcgjmlkcpckbbnpijhcambkago)
  (listing text and images: [docs/store-listing.md](docs/store-listing.md), `just store-images`).
- **Firefox Add-ons:** [listed](https://addons.mozilla.org/en-US/firefox/addon/flyerless/).
  A tag submits the new version to Mozilla; the workflow doesn't wait for its review.

## Limitations

- **Store sources can change.** A site redesign can break a store until its reader is updated.
  The update log in the settings shows which store failed.
- **Metro, Food Basics and Super C** only use your postal code to tell your province: Metro is in
  Ontario and Quebec, Food Basics in Ontario, Super C in Quebec. Within it, they show the flyer for
  the store you've picked on their websites, or a default store.
- **Firefox 143 or later.** Firefox asks before an extension can read other sites: press
  **Allow access** in the app the first time.
- **Desktop only.** Chrome on mobile doesn't run extensions, and Firefox for Android is untested.
- **Search is plain text** on brand and name, ignoring accents, capitals and plurals. "peanut
  butter" also finds peanut butter cookies. There are no synonyms or categories.
- **Unit prices compare within one unit type.** Per 100 g, per 100 mL and per item are listed
  separately.
- **Farm Boy** lists sale prices only: no regular prices and no product pages.
- **Walmart** and **Shoppers Drug Mart** take the longest, 1 to 2 minutes each, because each
  item's size is a separate request. Items whose size isn't given, or that come in a choice of
  sizes or products, are left out: about 50 of Shoppers' 500. Its weekend-only deals show from
  Saturday to Sunday.
- **Giant Tiger** has about 10 items a week: Flipp carries two pages of its flyer, and items in a
  range of sizes ("480-785 g") are left out.

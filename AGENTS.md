# AGENTS.md

Technical notes for agents working on Flyerless. The user-facing overview is in README.md.

## Data sources

- **Metro, Food Basics, Super C:** fetched directly from the flyer pages and parsed without an
  LLM. The grid is filtered to the printed flyer ("Flyer & Deals"; "All Deals" lists every
  promotion, ~12,000 products) and sorted A to Z. In the default order, products move between
  pages from one request to the next. Pages hold ~42 new products plus a repeated featured
  carousel, so a flyer is ~35 pages. Read to the last page the pagination shows, 4 at a time with
  a 0.5 s pause between batches. Benchmark (2026-12-09): Metro (1,469 items) and Food Basics
  (1,348) took 17 s together. Requests send the browser's cookies, so the picked store's flyer is
  returned.
- **Sobeys Inc. (Sobeys, FreshCo, Safeway, Thrifty Foods) and the Loblaw banners (No Frills,
  Superstore, Loblaws, Zehrs, Independent, Atlantic Superstore, Dominion, Maxi, Provigo):** these
  sites block scripted requests to their pages (Akamai bot protection). The services their pages call (Sobeys Inc.'s
  Algolia product index, one app with a search key per site; PC Express' API for the Loblaw banners) only answer the sites' own pages.
  The extension makes the same calls from a page on each site: its `robots.txt`, loaded in a
  hidden frame (`frames.js`), where `content/relay.js` makes the requests. Chrome holds the
  frames in an offscreen document (`offscreen.js`); Firefox has no offscreen API, but its
  background is a page, so `background.js` holds them itself. No window or tab opens. The sites send `X-Frame-Options: SAMEORIGIN`, so a session
  rule drops that header (and CSP) for those `robots.txt` frames only when they aren't in a tab,
  i.e. only for the extension's own frame.
  - Benchmark (2026-12-09, London, ON): Sobeys 1,603 items; FreshCo 733 (the index returns every
    promotion running at the store, a few more than the printed flyer); No Frills 1,394;
    Superstore 3,069; Loblaws 1,931. About 20 s per group of sites.
  - 2026-12-10: Safeway (Vancouver) 1,974 items, Thrifty Foods 1,113, Maxi (Montreal) 958. The
    Thursday flyer for the other Loblaw banners was still empty at 11 a.m.
  - For the Loblaw banners only the grocery aisles are read (Food, Household Supplies, Baby, Pet
    Food). Two-thirds of Superstore's flyer is beauty, home and toys.
  - These services are undocumented and can break whenever the sites change.
  - **Flipp fallback** (`fetchPcx`): when PC Express fails or answers with no items, the
    banner's printed flyer for the postal area is read from Flipp (merchant names in
    `PCX_BANNERS[...].flipp`; the flyer is "Weekly Flyer - Valid ..."). On 2026-12-13 PC Express
    answered 0 items for No Frills and Loblaws at every London store and date while Superstore
    had 2,038, and Flipp had both: No Frills 79 items kept of 235, Loblaws 157 of 340, about a
    minute each. It's saved even when under half of last week's (`saveRows(..., { fallback })`),
    and early in the week the `retry` alarm and `refreshStale` try PC Express again hourly. No
    store nearby still skips the banner.
  - Flipp's Loblaw items: meat and produce priced per pound (`price_text` "lb", often with
    "9.79/kg" in the description) are read per kg; "Member Price" and "Members save $6" are PC
    Optimum members' prices, labelled as such; "650/900 g" is a choice of sizes and dropped.
- **Farm Boy:** the flyer is a Flipp embed, but the site serves a plain specials list per store
  (`/weekly-flyer-specials/simple-flyer/`) that answers ordinary requests, so it's read directly.
  About 100 items, sale prices only (no regular price), no product pages (items link to the store's
  list). Its `robots.txt` asks for 10 s between requests, which the extension keeps. Farm Boy
  publishes no store coordinates, so `extension/data/farmboy-stores.json` maps each store to its
  postal area. Rebuild it with `node extension/scripts/farmboy-stores.mjs` (about 10 minutes; rerun
  when stores open).

- **Walmart:** walmart.ca answers scripted requests with a CAPTCHA, and its flyer page is a
  Flipp embed, so `lib/flipp.js` reads Flipp's app API (`backflipp.wishabi.com`, undocumented)
  instead. Don't use the embed's `flippenterprise.net` access token from Walmart's page; the
  permission check refuses it.
  - `/flyers?postal_code=<FSA>0A0` lists the area's flyers. The made-up `0A0` gives the same
    flyers as a real code, so only the FSA leaves the browser. Three characters alone return
    nothing. Flyers are regional (Montreal's differ from Toronto's).
  - Walmart also lists catalogues ("Toy Shop", "Holiday Gifting"); the weekly one is named "Flyer".
    `pickFlyer` takes the one running now.
  - `/flyers/<id>` gives ~600-800 items (`display_type` 1 are products, 5 banners) with names and
    prices, but only ~5% have a size in the name. `/items/<id>` has the size in `description`
    ("Each. 454 g. #30303114."), `dollars_off` for the regular price, and `ttm_url` for the
    walmart.ca product page. That's one request per item: 4 at once, 0.5 s between batches,
    about 0.17 s each; 1-2 minutes for a flyer.
  - Item ids are new every week (0 of 783 carried over), so `flippItems:<store id>` caches
    details only for the current flyer, which saves requests when the same flyer is fetched
    again. A 403 or 429 stops the fetch at once; what's cached is kept. Walmart and Shoppers
    run side by side (8 requests in flight at most): one after the other took 5 minutes, long
    enough for the browser to stop the worker.
  - Nothing marks an item's department (`category` is empty, and every `ttm_url` says
    `utm_campaign=grocery`, toys included), so only items with one weight, volume or sheet size
    are kept: about a third of the flyer. A size in the name counts only at its end
    (`sizeInName`): mid-name it's a phone's "5G" or one product of "carrots 1.36 kg or celery".
- **Shoppers Drug Mart:** shoppersdrugmart.ca answers scripts with 403 and isn't on PC Express
  (banner `shoppersdrugmart` has no stores), so it's read from Flipp like Walmart. Quebec's
  stores are Pharmaprix, another Flipp merchant, so there it finds no flyer and is skipped.
  - The flyer starts on Saturday, beside a "Catalogue" and an "Event" flyer that `pickFlyer`
    skips. Benchmark (2026-12-13, London, ON): 523 products, 370 priced, 51 kept, about 75 s.
  - Most deals name several products with a size for some ("McCAIN SUPERFRIES (650g) or
    PILSBURY TOASTER STRUDEL (6's)") and a description of "Selected Types & Sizes"; those give
    no unit price and are dropped.
  - Multi-buys: `pre_price_text` "2/", `current_price` the total, `price_text` "or 3.99 each".
  - Weekend-only deals (Coke and Pepsi 6 x 710 mL, 2 for $7) are items of their own with their
    own `valid_from`/`valid_to`. One starting after the flyer does gets `startsAt`, and the app
    hides it until that day.
- **Giant Tiger:** gianttiger.com (Shopify) answered `429 local_rate_limited` after two scripted
  requests, so it's read from Flipp like Walmart. The flyer is "Weekly Flyer", Wednesday to
  Tuesday; its sale end dates bring the daily check to it on Wednesday morning. Flipp had none
  for Vancouver (no BC stores), and Quebec gets a flyer of its own.
  - Benchmark (2026-12-13, London, ON): Flipp carries two pages, 23 products, 14 kept, 4 s.
  - Produce is sold by the bag in pounds, in the name ("5 lb russet potatoes") or description
    ("3 lb bagged"); `sizeIn` reads `lb`, and `sizeInName` lets only pounds lead a name. Most
    of the rest give a range ("Assort., 480-785 g") and are dropped.

## Request pacing

- Every outside request waits 50-300 ms first: `politeFetch` and `pause` in `lib/polite.js` for
  the service worker, and the same wait inline in `content/relay.js` for requests made from a
  store's page. Fixed pauses (0.5 s between batches for Metro, Walmart, PC Express pages and
  Sobeys store pages; Farm Boy's 10 s) get it on top.
- Requests give up after 30 s (`FETCH_TIMEOUT_MS` in `lib/polite.js`; `REQUEST_TIMEOUT_MS` in
  `frames.js` for requests through a store's page), so a stalled site can't hold up an update.
- `update()` claims `running` before its first await, and the once-per-session check is one shared
  promise: the browser starting runs it twice (top level and `onStartup`), which used to fetch
  every store twice.

## Store selection

- No postal code, no fetch: `update()` logs a message and returns, `refreshStale()` does nothing,
  and the app opens settings with a prompt instead of starting an update.
- First run: when nothing has been fetched yet, saving the first postal code (or granting site
  access in Firefox, if that comes last) starts an update. After that, changes wait for Update.
- Metro-platform stores carry `provinces` (Metro ON/QC, Food Basics ON, Super C QC), since their
  flyer is picked by cookie, not distance. Regional chains carry them too, so other provinces skip
  them without a request: Atlantic Superstore (PC Express banner `rass`, NS/NB/PE), Dominion
  (`dominion`, NL), Maxi (QC/NB), Provigo (QC); Safeway (BC/AB/SK/MB) and Thrifty Foods (BC),
  which also matters because the Sobeys reader takes the nearest store however far. `province()` in `lib/geo.js` maps the postal code's
  first letter; stores outside it are skipped with a log line.

- The user's postal code stays in the browser. Its first three characters (FSA) are looked up in
  `extension/data/fsa.json` (postal area centres, from GeoNames, CC BY 4.0). The nearest store wins.
- A chain with no store within 25 km (`MAX_STORE_KM` in `lib/geo.js`) is skipped (Zehrs, for
  London). PC Express store lists include coordinates.
- Sobeys and FreshCo's store finder needs a token their pages generate, so the extension reads
  their public store pages (listed in their sitemaps), checking URLs named after the user's town
  first, then every store page. That's 100+ requests where the chain has no stores, so the regional
  Sobeys chains (FreshCo, Safeway, Thrifty Foods) carry `provinces`.
- The chosen store is kept until the postal code moves to another area. "None within 25 km" is
  kept too (`store: null` in `storeChoice`), and checked again after 30 days.

## Refresh schedule

- Flyers switch on Thursdays. Every store refreshes at 6 a.m. Thursday (local time).
- Once per browser session, any store whose data predates the latest switch refreshes. This covers
  a closed browser or a failed fetch.
- Every morning, a store with a sale that ended since its last fetch is fetched again, because some
  sales end mid-week.
- A store's API can answer with a near-empty flyer for hours after the switch (PC Express on
  2026-12-10: No Frills 1 item, Loblaws 4, Superstore 855, where the week before had ~1,400,
  ~1,900 and ~2,200; the sites' own flyer pages were empty too). In the first two days of the
  week, a flyer under half of last week's item count (from the price history; 50+ items last
  week), or an empty one even with no history (a store added that week), isn't saved: the
  earlier data stays, the log says the new flyer isn't out yet, and a `retry` alarm tries again
  in an hour. A near-empty flyer already saved this week counts as stale too. `flyerNotOut()` in `lib/catalog.js`.

## Sale end dates

- Sobeys and FreshCo give each promotion's end date. The Loblaw banners give each deal's last day.
  Farm Boy gives its specials' dates.
- Metro, Food Basics and Super C give none, so their sales end with the flyer week (Wednesday).
- Rows show "ends Sun" or "ends today". Ended sales are hidden until the store is fetched again.

## Storage

- Flyers, price history and store choices live in `chrome.storage.local`. Each store keeps one
  price per item per flyer week, for 12 weeks.
- The app doesn't watch `chrome.storage.local`: its change events carry the old and new rows and
  history, megabytes per store. The worker sets `rowsSaved` in session storage after each save,
  and the app reloads on that.
- The postal code, store on/off choices (`prefs`) and the grocery list (one `li:<hash>` key per
  item, so edits on two computers merge) live in `chrome.storage.sync` and follow the user's
  browser sync. Keys and merging are in `lib/sync.js`; design and limits (100 KB, 8 KB per item,
  Brave needs Extensions sync on) in `docs/plans/sync/README.md`. Store definitions come from
  `lib/stores.js`, never from storage.
- 0.1.0 kept settings and the list in local storage. The worker moves them to sync each time it
  starts (`moveToSync`); until then `getSettings()` reads the local copy.
- Typed storage reads and the settings and list helpers are in `lib/storage.js`; shared shapes
  are in `lib/types.js`.

## Unit price parsing

`lib/units.js` parses sizes such as `500 g`, `1,5 kg`, `2 x 375 mL`, `12 un`, `/lb` and `/kg` into
grams, millilitres, sheets, metres or items, then computes the unit price: per 100 g, per 100 mL,
per 100 sheets, per metre, or per item.

- Items sold by weight use the per-kg price.
- Multi-buys ("2 for $8") are priced per item.
- Vitamin doses ("60 x 10 mg") are priced per tablet.
- Unit prices compare only within one unit type.

## Search ranking

`search()` in `lib/catalog.js` keeps rows where every search word (or its singular) starts a word
in brand + name, ignoring case and accents. The app then lists best matches (`isBestMatch()`)
ahead of the rest within each heading of the chosen sort, in one list: nothing is hidden, since
the guess is often wrong (Sobeys' "Frozen Pizza Bacon" counts as bacon, not pizza). Store
categories (returned by Sobeys, FreshCo and PC Express, not stored yet) would do better.

- A best match has the last search word as the name's head noun. Grocery names mostly end with
  what the thing is, but Sobeys, FreshCo and the Loblaw banners often put the flavour last
  ("Pudding Cups Banana"), so a word list or "last word" rule isn't enough.
- `headStats()` learns from the catalog how often each word ends a name: "yogurt" 0.55, "pizza"
  0.46, "banana" 0.16. A name isn't a best match if another word in it scores over 1.5x the head
  (`OUTRANK`). Words seen 10+ times that rarely end a name ("lean") are skipped as descriptors.
- Head-noun detection handles commas (the part ending in the most product-like word: "Hawaiian
  Pizza, Casa Di Mama", "Chicken, Bacon and Onion Pizza"), cuts at with/on/in/for/from, and
  ignores packaging and units ("Bag of Apples", "4 lb bag").
- Hand-rolled on purpose: no search library. BM25-style ranking wouldn't help, since the term
  appears once in every match.
- **Check changes against real data, not a few names.** `test/catalog-names.json` holds every
  product name from a real fetch (refresh with `just export-names`). `test/search-cases.js` lists
  searches with names that must and mustn't be best matches; `test/search.test.js` asserts them.
  `just search-eval [query...]` prints the split for every case; diff its output before and
  after a change, since most regressions show up in searches no case covers. Known misses are
  listed in `search-cases.js` and printed by the eval.

## Price validation

`lib/validate.js` flags an item as "check price" when:

- its price is zero or over $500, or
- it has at least 3 earlier weeks of prices and its unit price is more than 2x above or below the
  median of those weeks (catches misreads such as `$59.90` for `$5.99`).

## Module layout

```
extension/
  manifest.json     MV3 manifest
  background.js     service worker: stores, updates, schedule, saving
  frames.js         hidden frames for sites that only answer their own pages
  offscreen.js      Chrome's offscreen document, which runs frames.js (Firefox's background does)
  content/relay.js  makes those requests from inside the site's frame
  app.html/.js/.css the app page
  lib/              parsers and logic, no browser APIs: metro, pcexpress, sobeys, flipp,
                    farmboy, units, validate, catalog, list, geo, schedule, polite,
                    stores, sync;
                    plus types.js and storage.js
  data/             fsa.json, farmboy-stores.json
  scripts/          farmboy-stores.mjs
  test/             node --test
```

## Commands and checks

- `just chrome`: launches a browser with the extension from this checkout and a profile of its own
  (`.brave-profile/`, `.chromium-profile/` or `.chrome-profile/`). `scripts/browser.sh` picks
  the browser: `BROWSER_BIN`, else Brave, else Chromium, else Google Chrome. Chrome 137+ ignores
  `--load-extension` by default; the recipe turns that check off, but newer versions may still
  refuse.
- `just setup`: `npm install` (dev only).
- `just test`: runs `node --test` and `tsc`. `tsc` only reads the code; it uses JSDoc
  `// @ts-check`-style types and no build step.
- `just screenshot [term]`: `scripts/screenshot.mjs` starts the same browser headless (a throwaway profile,
  every outside host unresolvable), seeds `chrome.storage.local` with the sample items in the
  script, run through `buildRows`, and a sample postal code, searches, and saves
  `docs/screenshot.png`. It and `scripts/export-names.mjs` drive the browser with
  `scripts/headless.mjs` (the DevTools protocol over Node's built-in WebSocket; no packages). Retake it when the app's look changes. The items are made up, not real prices.
- `just store-images`: the same script with `--store` writes the Chrome Web Store images to
  `docs/store/` (three 1280x800 screenshots, the 440x280 promo tile and the padded 128x128 store icon). The listing text is in
  `docs/store-listing.md`.
- After changing extension code, re-run `just chrome` or reload from `brave://extensions`.
  Restarting the browser can keep an old service worker running.

## Packaging and release

- Modelled on `davegallant/rfd-enhancement-suite`. `scripts/stage-extension.mjs` copies an
  allowlist from `extension/` into `dist/extension`; add new runtime files there or they won't
  ship. `web-ext lint` and `web-ext build` run on the staged copy.
- `.github/workflows/ci.yaml`: lint, build, tests and type check on pushes to main and on PRs.
- `.github/workflows/publish.yaml`: on a `v*` tag, checks the tag matches the manifest version,
  builds one zip for both stores, submits to the Chrome Web Store (`CWS_*` secrets) and Firefox
  Add-ons (`AMO_JWT_*` secrets) when those secrets exist, and makes a GitHub release from the
  `CHANGELOG.md` section for that version.
- `scripts/store-secrets.sh` regenerates and sets those secrets (an interactive wizard; run it
  yourself, not from an agent). The Google OAuth client lives in its own Cloud project.
- The manifest lists `background.scripts` (Firefox) beside `service_worker` (Chrome), a gecko id
  of `flyerless@davegallant.ca`, and `locationInfo` as collected data: the postal area goes to
  Flipp, and the nearest store's number (worked out locally) to every other chain. Keep
  `PRIVACY.md` and `docs/store-listing.md` in step when what's sent changes.
- Firefox (143+, for `storage.local.getKeys`) runs it. What differs from Chrome:
  1. **Hidden frames:** no `chrome.offscreen`, so `background.js` calls `runJob` from `frames.js`
     directly in its background page. `web-ext lint` still warns about the guarded offscreen calls
     and the `offscreen` permission.
  2. **Relay:** no `location.ancestorOrigins`, so `content/relay.js` relies on its origin checks
     (messages only from, and posts only to, the extension's origin). A content script's own
     `fetch` isn't the page's in Firefox, so it uses `content.fetch` with `cloneInto(init)`.
  3. **Host permissions** are optional in Firefox MV3. The app shows an "Allow access" bar when
     they're missing, and Update asks for them; `update()` skips each store whose site it can't
     reach, so a release that adds a site doesn't stop the others. Chrome disables an updated
     extension that asks for new hosts until the user accepts, so add sites in as few releases
     as possible.
  - Tested 2026-12-10 in LibreWolf 161, London, ON: every store that works in Brave worked.
  - `just firefox` uses web-ext with Firefox. LibreWolf forces the remote debugger off
    (`librewolf.cfg`), so web-ext can't install there; the recipe sideloads a proxy file pointing
    at `extension/` into `.librewolf-profile` instead (needs `xpinstall.signatures.required`
    off, which LibreWolf allows and release Firefox doesn't).
  - Next: submit to Firefox Add-ons, or self-host unlisted signing with an `update_url`.
- Lint also warns about `innerHTML` in `app.js` (values go through `esc()`); AMO reviewers may ask.

## Known fragility

- Undocumented store endpoints and pages can change without notice. When a store breaks, check
  the update log in settings first to see which store failed, then update its parser in `lib/`.
- Within their provinces, Metro, Food Basics and Super C depend on the cookie-selected store.

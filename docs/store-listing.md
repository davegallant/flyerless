# Chrome Web Store listing

Text to paste into the Chrome Web Store developer dashboard, by tab. Images are in
`docs/store/`; retake them with `just store-images`. Keep this in step with `PRIVACY.md` and the
manifest's permissions.

## Package

Upload `web-ext-artifacts/flyerless-<version>.zip` from `just build`. Use the zip, not a `.crx`:
the store signs the package itself.

## Store listing

**Description:** don't list the store names. The store rejected 0.1.0 for "keyword spam" over
that list; the README has it instead.

```
Flyerless puts this week's grocery flyers from the stores near you into one searchable list,
ranked by unit price (per 100 g, per 100 mL, per item) instead of sticker price, so you can see
which deal is really cheapest.

It reads the weekly flyers of 11 major Canadian grocery chains (the full list is on the
homepage). Enter your postal code and Flyerless picks the nearest store of each chain.

• Search every flyer at once: "coffee", "chicken", "peanut butter".
• See the cheapest per 100 g or per item first, with sale and regular prices and how much is off.
• With nothing typed, browse the week's biggest discounts.
• Build a grocery list grouped by store, with totals; tick items off as you shop, or copy it as
  text.
• Flyers refresh by themselves every Thursday, when stores switch to the new week.
• Prices that look misread are marked "check price".

No account, no server, no ads, no tracking. Everything stays in your browser.

Flyerless is an independent project, not affiliated with any grocery store.
```

- **Category:** Shopping
- **Language:** English
- **Store icon (128x128):** `docs/store/icon-128.png` (96 px artwork with transparent padding, as
  the store asks)
- **Screenshots (1280x800):** `docs/store/screenshot-search.png`, `screenshot-deals.png`,
  `screenshot-list.png`
- **Small promo tile (440x280):** `docs/store/promo-tile.png`
- **Marquee promo tile (1400x560, optional):** `docs/store/marquee-tile.png`
- **Homepage URL:** https://github.com/davegallant/flyerless
- **Support URL:** https://github.com/davegallant/flyerless/issues

## Privacy practices

**Single purpose:**

```
Show this week's grocery flyer deals from the stores near the user in one searchable list,
ranked by unit price.
```

**Permission justifications:**

| Permission | Justification |
| --- | --- |
| `storage` | Saves this week's flyer items in the browser, and the user's postal code, store choices and grocery list in the browser's synced storage, so they follow the user's own browser sync to their other computers. |
| `unlimitedStorage` | A week of flyers from up to 18 stores is about 12,000 items, and 12 weeks of earlier prices are kept to flag misread prices, which can grow past the default 10 MB limit. |
| `alarms` | Refreshes the flyers every Thursday at 6 a.m., when stores switch to the new week, and checks each morning for sales that ended mid-week. |
| `offscreen` | The Sobeys-owned chains (Sobeys, FreshCo, Safeway, Thrifty Foods) and the Loblaw-owned ones (No Frills, Real Canadian Superstore, Loblaws, Zehrs, Your Independent Grocer, Atlantic Superstore, Dominion, Maxi, Provigo) serve their flyer data only to their own pages. The extension opens a hidden offscreen document that frames a page from the store's site (its robots.txt) and requests the flyer data from there, without opening a tab. |
| `declarativeNetRequestWithHostAccess` | Those sites send X-Frame-Options and Content-Security-Policy headers that stop their pages loading in a frame. A session rule removes those two headers only for the store's robots.txt, only when it's loaded as a frame outside any tab (the extension's own offscreen document). Pages the user visits in tabs are never changed. |
| Host permissions | Each listed host is a grocery store site the extension reads flyer data from, plus backflipp.wishabi.com (Flipp), which serves Walmart's, Shoppers Drug Mart's and Giant Tiger's flyers, and a Loblaw-owned chain's when its own site has none. No other sites. |
| Content script | Runs only on those stores' robots.txt pages, inside the extension's hidden frame, to make the flyer data requests from the store's own site. It doesn't run in pages the user visits. |

**Remote code:** No, I am not using remote code. All JavaScript is in the package.

**Data usage:** tick **Location**. The first three characters of the postal code go to Flipp to
find the area's Walmart, Shoppers Drug Mart and Giant Tiger flyers; other stores receive only the nearest store, worked out in the
browser. Nothing else is collected.

Certify all three: not sold to third parties; not used or transferred for purposes unrelated to
the single purpose; not used to determine creditworthiness or for lending.

**Privacy policy URL:** https://github.com/davegallant/flyerless/blob/main/PRIVACY.md

## Distribution

- **Visibility:** Public, or Unlisted to share by link only.
- **Regions:** Canada only. Every store is Canadian.
- **Trader status:** non-trader, for a free personal project. A trader declaration publishes a
  contact address.

## After the first upload

Add the `CWS_*` secrets to the GitHub repo (see the README's Releasing section). From then on,
a `v<version>` tag publishes new versions through the publish workflow.

# Plan: sync settings and the grocery list across devices

**Status:** done (2026-12-10). Store installs share one extension ID on every device, which sync
needs; unpacked copies only match if they load from the same folder path. Two changes from the
plan below: the move from local storage runs each time the worker starts, not only in
`onInstalled`, so a failed move is retried; and the quota guard is the browser's own error
(the app says the list is full), not a count.

## Goal

The postal code, store on/off choices and grocery list follow the user to every computer signed
in to the same browser sync. Flyers and price history stay local: each device fetches its own,
and the Thursday refresh keeps them current.

## Findings

### `chrome.storage.sync` limits (Chromium)

- 102,400 bytes in total (`QUOTA_BYTES`), 8,192 bytes per item (key + JSON value), 512 items.
- 120 writes a minute, 1,800 an hour. A `set` or `remove` with several keys counts once.
- With browser sync off, it behaves as local storage with the same limits. No special case
  needed.
- Flyers (several MB) and `history:*` don't fit and aren't worth syncing.

### Brave Sync carries it, if "Extensions" is on

Tested 2026-12-09 on Brave 1.100 (Chromium 158) with `brave-sync-test.mjs` in this folder: two
throwaway profiles on one Mac join a new sync chain, profile A writes to `chrome.storage.sync`
from an unpacked probe extension (`probe/`), profile B polls for the value. The chain is
deleted afterwards.

| Extensions sync type | Result |
| --- | --- |
| off (Brave's default: only Bookmarks) | Not received in 4 minutes; `Extension settings` "Not Running" in `brave://sync-internals` |
| on | Received in ~25 s; `Extension settings` "Running", 1 entity on each side |

So Brave users must turn on **Extensions** in Brave's sync settings (`brave://settings/braveSync`)
on each device. That also syncs the extension install. Chrome's sync includes extensions by
default.

Background: Brave staff said in 2021 that extension data syncs if the extension uses the sync
storage API ([forum](https://community.brave.app/t/sync-not-syncing-extensions-and-extension-settings/313353)).
An open issue reports the `Extension settings` type failing to configure on one device
([brave/brave-browser#46983](https://github.com/brave/brave-browser/issues/46983)); it didn't
happen in the test.

Rerun the test: `node docs/plans/sync/brave-sync-test.mjs` (add `--headful` to watch). It drives
Brave's settings page over the DevTools protocol: `SyncSetupGetSyncCode` and
`SyncSetupSetSyncCode` to create and join the chain, `SyncPrefsDispatch` and
`SyncSetupSetDatatypes` to turn on Extensions, `SyncPermanentlyDeleteAccount` to clean up.

## Design

### What goes in `storage.sync`

- `prefs`: `{ postalCode, enabled: { <store id>: boolean } }`. Only the user's choices; store
  definitions come from the code, as `getSettings()` already merges them. ~300 bytes.
- `li:<key>`: one key per grocery list entry. Same fields as now (`KEEP` in `lib/list.js`
  plus `id`, `addedAt`, `done`); 300-500 bytes each. Use a short stable hash of `listId(row)`
  for `<key>` so keys stay under a few dozen bytes.

`storeChoice` (the nearest Sobeys/FreshCo store) stays local: it's derived from the postal code
and each device can work it out again.

### Why one key per list item

`storage.sync` resolves conflicts per key, last write wins. With the whole list in one key,
ticking an item on one computer while adding one on another loses one of the changes. Per-item
keys merge naturally: different items never collide, and the same item settles on the latest
write. Removing an item is removing its key.

Capacity: ~100 KB at ~400 bytes is about 200-250 items, far more than a grocery list. Past
~200 items, refuse to add with a message (or drop the oldest ticked items) rather than fail.

### Code changes

1. `lib/storage.js`: add a typed `Sync` shape (`prefs`, `li:*`) and `getSync` helpers.
2. Settings: `getSettings()` in `background.js` and the app read `prefs` from sync and merge
   it into the store definitions; writes from the settings dialog and postal input go to sync.
3. List: `saveList` in `app.js` becomes per-item `set`/`remove` calls; `loadData()` assembles
   the list from `li:*` keys. `toggle` and `groupList` in `lib/list.js` stay as they are.
4. Change listeners: `chrome.storage.onChanged` with `area === "sync"` re-renders the list and,
   for `prefs`, reloads settings. When the postal code changes from another device, the worker
   should treat it like a local change (flyers for the new area on the next update).
5. Migration, once (`onInstalled`): if sync has no `prefs`, copy local `settings` and `list`
   into it; then drop the local copies. If sync already has data (a second device), sync wins
   and the local list is merged in, so nothing is lost.
6. Export JSON: include the sync data. Delete all data: clear sync too, and say it clears
   every device.
7. Settings dialog: one line under the postal code, e.g. "Your postal code, stores and list
   sync through your browser. In Brave, turn on Extensions in Sync settings."
8. Tests: per-item key derivation, migration merge, quota guard (pure functions in `lib/`).
9. Docs: README "Your data" and `PRIVACY.md` (data now goes through the browser's sync
   service, encrypted by Brave's sync chain or the user's Google account); AGENTS.md storage
   section; store listing privacy answers stay the same (no new data, no server of ours).

### Not doing

- Syncing flyers or price history (too big; each device refetches cheaply).
- Our own server or account (against the "no server" promise).
- Mobile: Chrome and Brave on phones don't run extensions.

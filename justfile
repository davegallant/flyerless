ext_dir := justfile_directory() + "/extension"

# list recipes
default:
    @just --list

# Picks Brave, else Chromium, else Chrome (BROWSER_BIN overrides; see scripts/browser.sh). Uses its
# own profile, .<browser>-profile, so your real profile is untouched; data persists between runs.
# Re-run after editing extension files; they're re-read on each launch.
# restart the browser with the extension loaded from this checkout and open the app
run:
    #!/bin/sh
    set -e
    bin=$(scripts/browser.sh)
    case "$bin" in *[Bb]rave*) name=brave ;; *[Cc]hromium*) name=chromium ;; *) name=chrome ;; esac
    profile="{{justfile_directory()}}/.$name-profile"
    pkill -f "user-data-dir=$profile" || true
    sleep 1
    echo "Starting $bin"
    # Google Chrome 137+ ignores --load-extension unless this feature is off, and newer
    # versions may ignore it regardless; Brave and Chromium honour it
    "$bin" --user-data-dir="$profile" --no-first-run --no-default-browser-check \
        --disable-features=DisableLoadExtensionCommandLineSwitch \
        --load-extension="{{ext_dir}}" --disable-extensions-except="{{ext_dir}}" \
        "chrome-extension://$(just ext-id)/app.html" >/dev/null 2>&1 &

# print the extension's ID (Chromium derives it from the unpacked folder's path)
ext-id:
    @printf '%s' "{{ext_dir}}" | shasum -a 256 | head -c 32 | tr '0-9a-f' 'a-p'

# install the dev tools: tests, type checker, web-ext (the extension itself needs nothing installed)
setup:
    npm install

# run the extension's tests and type check
test:
    npm test
    npm run typecheck

# show how searches split into best matches and mentions, over the real names in the test fixture
search-eval *queries:
    node scripts/search-eval.mjs {{queries}}

# refresh extension/test/catalog-names.json from the flyers stored in the `just run` profile
export-names:
    node scripts/export-names.mjs

# check the store package with Firefox's add-on linter
lint:
    npm run lint

# build the store package (web-ext-artifacts/flyerless-<version>.zip), for both stores
build:
    npm run build

# retake docs/screenshot.png in a headless browser with sample items (optionally for another search)
screenshot term="coffee":
    node scripts/screenshot.mjs "{{term}}"

# retake the Chrome Web Store images in docs/store/ (1280x800 screenshots, 440x280 promo tile)
store-images:
    node scripts/screenshot.mjs --store

# run the extension in a temporary Firefox profile (it doesn't work in Firefox yet: no offscreen API)
firefox:
    npm run start:firefox

ext_dir := justfile_directory() + "/extension"

# list recipes
default:
    @just --list

# Picks Brave, else Chromium, else Chrome (BROWSER_BIN overrides; see scripts/browser.sh). Uses its
# own profile, .<browser>-profile, so your real profile is untouched; data persists between runs.
# Re-run after editing extension files; they're re-read on each launch.
# run the extension in Brave, Chromium or Chrome and open the app
chrome:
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

# refresh extension/test/catalog-names.json from the flyers stored in the `just chrome` profile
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

# Firefox: web-ext runs it in a temporary profile and reloads it on edits. LibreWolf turns off the
# remote debugger web-ext installs through, so there the extension is sideloaded (a proxy file
# pointing at this checkout) into .librewolf-profile, which persists; re-run after edits.
# FIREFOX_BIN overrides the browser (see scripts/firefox.sh).
# run the extension in Firefox or LibreWolf and open the app
firefox:
    #!/bin/sh
    set -e
    bin=$(scripts/firefox.sh)
    case "$bin" in
      *[Ll]ibre[Ww]olf*) ;;
      *) exec npx web-ext run --source-dir extension --firefox="$bin" ;;
    esac
    profile="{{justfile_directory()}}/.librewolf-profile"
    id=flyerless@davegallant.ca
    pkill -f -- "-profile $profile" || true
    sleep 1
    mkdir -p "$profile/extensions"
    printf '%s\n' "{{ext_dir}}" > "$profile/extensions/$id"
    # a fixed internal UUID keeps the app's URL and its stored data the same across launches
    cat > "$profile/user.js" <<EOF
    user_pref("xpinstall.signatures.required", false);
    user_pref("extensions.autoDisableScopes", 0);
    user_pref("browser.shell.checkDefaultBrowser", false);
    user_pref("extensions.webextensions.uuids", "{\"$id\":\"6f1e0b52-8c1a-4c55-9a0e-f1e7e5a1e55c\"}");
    EOF
    # forget the add-on cache so the checkout's current files load
    rm -f "$profile/addonStartup.json.lz4" "$profile/extensions.json"
    echo "Starting $bin"
    "$bin" -no-remote -profile "$profile" \
        "moz-extension://6f1e0b52-8c1a-4c55-9a0e-f1e7e5a1e55c/app.html" >/dev/null 2>&1 &

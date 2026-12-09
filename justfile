brave_bin := env("BRAVE_BIN", if os() == "macos" { "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser" } else { "brave" })
ext_dir := justfile_directory() + "/extension"
profile := justfile_directory() + "/.brave-profile"

# list recipes
default:
    @just --list

# Uses its own profile in .brave-profile (your real Brave profile is untouched; data persists
# between runs). Re-run after editing extension files; they're re-read on each launch.
# restart Brave with the extension loaded from this checkout and open the app
brave:
    -pkill -f "user-data-dir={{profile}}"
    sleep 1
    "{{brave_bin}}" --user-data-dir="{{profile}}" --no-first-run --no-default-browser-check \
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

# check the store package with Firefox's add-on linter
lint:
    npm run lint

# build the store package (web-ext-artifacts/flyerless-<version>.zip), for both stores
build:
    npm run build

# retake docs/screenshot.png in headless Brave with sample items (optionally for another search)
screenshot term="coffee":
    BRAVE_BIN="{{brave_bin}}" node scripts/screenshot.mjs "{{term}}"

# run the extension in a temporary Firefox profile (it doesn't work in Firefox yet: no offscreen API)
firefox:
    npm run start:firefox

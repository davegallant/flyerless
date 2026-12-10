#!/bin/sh
# Print the path of a Firefox-family browser for `just firefox`: FIREFOX_BIN if set, else Firefox,
# else LibreWolf. Exits 1 if none is found.
if [ -n "$FIREFOX_BIN" ]; then echo "$FIREFOX_BIN"; exit 0; fi
for app in "Firefox:firefox" "Firefox Developer Edition:firefox" "Firefox Nightly:firefox" "LibreWolf:librewolf"; do
  for dir in /Applications "$HOME/Applications"; do
    bin="$dir/${app%%:*}.app/Contents/MacOS/${app##*:}"
    if [ -x "$bin" ]; then echo "$bin"; exit 0; fi
  done
done
for cmd in firefox librewolf; do
  if command -v "$cmd" >/dev/null 2>&1; then command -v "$cmd"; exit 0; fi
done
echo "No Firefox or LibreWolf found. Set FIREFOX_BIN to the browser's executable." >&2
exit 1

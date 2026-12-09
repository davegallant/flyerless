#!/bin/sh
# Print the path of the browser to run the extension in: BROWSER_BIN if set, else Brave, else
# Chromium, else Google Chrome. Exits 1 if none is found.
if [ -n "$BROWSER_BIN" ]; then echo "$BROWSER_BIN"; exit 0; fi
for app in "Brave Browser" "Chromium" "Google Chrome"; do
  for dir in /Applications "$HOME/Applications"; do
    bin="$dir/$app.app/Contents/MacOS/$app"
    if [ -x "$bin" ]; then echo "$bin"; exit 0; fi
  done
done
for cmd in brave-browser brave chromium chromium-browser google-chrome google-chrome-stable; do
  if command -v "$cmd" >/dev/null 2>&1; then command -v "$cmd"; exit 0; fi
done
echo "No Brave, Chromium or Chrome found. Set BROWSER_BIN to the browser's executable." >&2
exit 1

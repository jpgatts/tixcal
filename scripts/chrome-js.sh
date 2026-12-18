#!/bin/zsh
# Runs a JavaScript file in the first Chrome tab whose URL contains a pattern,
# and prints the result. Used to inspect Proton Calendar and the Tixeo portal
# while developing (read the DOM, open the editor with the "n" shortcut, fill
# fields...).
#
#   scripts/chrome-js.sh calendar.proton.me snippet.js
#   scripts/chrome-js.sh cloud.tixeo.com snippet.js
#
# Requires, in Chrome: View > Developer > Allow JavaScript from Apple Events.
# The script runs in the page's main world, not the extension's. It returns
# synchronously: for async work, store the result in window.__x and read it
# with a second call.
set -e
PATTERN="$1"
JS=$(cat "$2")
osascript - "$PATTERN" "$JS" <<'AS'
on run argv
  set pattern to item 1 of argv
  set js to item 2 of argv
  tell application "Google Chrome"
    repeat with w in windows
      repeat with t in tabs of w
        if URL of t contains pattern then
          return execute t javascript js
        end if
      end repeat
    end repeat
  end tell
  return "NO TAB matching " & pattern
end run
AS

#!/bin/sh
# Builds the small app that hears Mako's sound for the visuals. Building it again makes macOS ask for permission again, so only when its source changed.
here=$(cd "$(dirname "$0")" && pwd)
app="$HOME/Library/Application Support/mako/plugin-data/player-for-spotify/Player Visuals.app"
source=$(cat "$here/listener.swift" "$here/Info.plist" | shasum -a 256)
[ "$(cat "$app.source" 2>/dev/null)" != "$source" ] || exit 0
xcode-select -p >/dev/null 2>&1 || { echo "The visuals can't hear the music yet: they need Apple's command line tools. Run xcode-select --install, then this again."; exit 0; }
mkdir -p "$app/Contents/MacOS"
if cp "$here/Info.plist" "$app/Contents/" && swiftc -O -swift-version 5 "$here/listener.swift" -o "$app/Contents/MacOS/listener" && codesign --force --sign - "$app"; then
  echo "$source" > "$app.source"
else
  echo "Couldn't build the listener, so the visuals won't hear the music."
fi

#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$here/env.sh"
source "$here/gen-patch.sh"
native="$(cd "$here/../../native/tend-shell" && pwd)"
tauri="$here/../../node_modules/.bin/tauri"
[[ -x "$tauri" ]] || { echo "run 'bun install' in tend/ first — $tauri is missing" >&2; exit 1; }
[[ -d "${DEVELOPER_DIR:-}" ]] || { echo "Xcode.app is missing (DEVELOPER_DIR=$DEVELOPER_DIR) — install it from the App Store" >&2; exit 1; }
cd "$native"
apple="$native/gen/apple"
if [[ ! -d "$apple" ]]; then
  echo "gen/apple is missing — running 'tauri ios init'"
  "$tauri" ios init --ci
fi
gen_patch_apple "$apple" "$native"
gen_patch_icons "$native" "$tauri"
[[ -d "$apple/build/arm64-sim/Tend.app" ]] && mv "$apple/build/arm64-sim/Tend.app" "$apple/build/arm64-sim/Tend-previous-$(date +%s).app"
"$tauri" ios build --debug --target aarch64-sim "$@"
app="$apple/build/arm64-sim/Tend.app"
[[ -d "$app" ]] || app="$(find "$apple/build" -maxdepth 2 -name 'Tend.app' -type d | head -1)"
[[ -d "$app" ]] || { echo "no Tend.app under $apple/build" >&2; exit 1; }
/usr/libexec/PlistBuddy -c 'Print :NSAppTransportSecurity:NSAllowsArbitraryLoads' "$app/Info.plist" >/dev/null \
  || { echo "the built Info.plist lacks NSAllowsArbitraryLoads — the ATS patch did not land" >&2; exit 1; }
/usr/libexec/PlistBuddy -c 'Print :NSCameraUsageDescription' "$app/Info.plist" >/dev/null \
  || { echo "the built Info.plist lacks NSCameraUsageDescription — the camera patch did not land" >&2; exit 1; }
/usr/libexec/PlistBuddy -c 'Print :CFBundleURLTypes:0:CFBundleURLSchemes:0' "$app/Info.plist" | grep -qx tend \
  || { echo "the built Info.plist lacks the Tend incoming-URL scheme — the URL patch did not land" >&2; exit 1; }
echo "$app"

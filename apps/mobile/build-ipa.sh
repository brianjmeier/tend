#!/usr/bin/env bash
# Builds the iOS half of one paired Tend mobile release: a development-signed
# arm64 IPA for the configured Apple team. Public invocations redirect to
# build-mobile.sh so an IPA is never published without the matching APK.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${TEND_MOBILE_PAIRED_BUILD:-}" != "1" ]]; then
  [[ $# -eq 0 ]] || { echo "the paired mobile build accepts no platform-specific arguments" >&2; exit 2; }
  exec "$here/build-mobile.sh"
fi
[[ -n "${TEND_MOBILE_OUTPUT:-}" ]] \
  || { echo "build-ipa.sh is an internal half of build-mobile.sh" >&2; exit 2; }
# shellcheck source=env.sh
source "$here/env.sh"
# shellcheck source=gen-patch.sh
source "$here/gen-patch.sh"
native="$(cd "$here/../../native/tend-shell" && pwd)"
tauri="$here/../../node_modules/.bin/tauri"
[[ -x "$tauri" ]] || { echo "run 'bun install' in tend/ first — $tauri is missing" >&2; exit 1; }
[[ -d "${DEVELOPER_DIR:-}" ]] || { echo "Xcode.app is missing (DEVELOPER_DIR=$DEVELOPER_DIR) — install it from the App Store" >&2; exit 1; }
[[ -n "${APPLE_DEVELOPMENT_TEAM:-}" ]] || { echo "APPLE_DEVELOPMENT_TEAM is required for the device IPA" >&2; exit 1; }

cd "$native"
apple="$native/gen/apple"
if [[ ! -d "$apple" ]]; then
  echo "gen/apple is missing — running 'tauri ios init'"
  "$tauri" ios init --ci
fi
gen_patch_apple "$apple" "$native"
gen_patch_icons "$native" "$tauri"

# Xcode's archive/export pipeline requires fresh destinations. Keep previous
# generated products beside the new ones for diagnosis; gen/apple is derived.
previous="$(date +%s)"
[[ ! -f "$apple/build/arm64/Tend.ipa" ]] \
  || mv "$apple/build/arm64/Tend.ipa" "$apple/build/arm64/Tend-previous-$previous.ipa"
[[ ! -d "$apple/build/tend-native_iOS.xcarchive" ]] \
  || mv "$apple/build/tend-native_iOS.xcarchive" "$apple/build/tend-native_iOS.previous-$previous.xcarchive"

"$tauri" ios build --debug --target aarch64
ipa="$apple/build/arm64/Tend.ipa"
[[ -f "$ipa" ]] || { echo "no Tend.ipa under $apple/build/arm64" >&2; exit 1; }
unzip -tq "$ipa" >/dev/null
entries="$(unzip -Z1 "$ipa")"
grep -Fx 'Payload/Tend.app/embedded.mobileprovision' <<< "$entries" >/dev/null \
  || { echo "the IPA lacks its development provisioning profile" >&2; exit 1; }
grep -Fx 'Payload/Tend.app/_CodeSignature/CodeResources' <<< "$entries" >/dev/null \
  || { echo "the IPA lacks its code-signature resources" >&2; exit 1; }
scheme="$(unzip -p "$ipa" Payload/Tend.app/Info.plist \
  | plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw -o - -)"
[[ "$scheme" == "tend" ]] \
  || { echo "the IPA lacks the Tend incoming-URL scheme" >&2; exit 1; }
cp "$ipa" "$TEND_MOBILE_OUTPUT"
echo "$TEND_MOBILE_OUTPUT"

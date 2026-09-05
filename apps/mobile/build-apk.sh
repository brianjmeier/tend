#!/usr/bin/env bash
# Builds the Android half of one paired Tend mobile release. Public invocations
# redirect to build-mobile.sh so an APK is never published without the matching
# signed IPA. Run from anywhere; needs the toolchain in env.sh.
# native/tend-shell/gen/android is Tauri's output and is not committed: a missing one
# is regenerated here (`tauri android init`) and Tend's edits re-applied
# (gen-patch.sh) — idempotently, so an existing one is patched again for free.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ "${TEND_MOBILE_PAIRED_BUILD:-}" != "1" ]]; then
  [[ $# -eq 0 ]] || { echo "the paired mobile build accepts no platform-specific arguments" >&2; exit 2; }
  exec "$here/build-mobile.sh"
fi
[[ -n "${TEND_MOBILE_OUTPUT:-}" ]] \
  || { echo "build-apk.sh is an internal half of build-mobile.sh" >&2; exit 2; }
# shellcheck source=env.sh
source "$here/env.sh"
# shellcheck source=gen-patch.sh
source "$here/gen-patch.sh"
native="$(cd "$here/../../native/tend-shell" && pwd)"
tauri="$here/../../node_modules/.bin/tauri"
[[ -x "$tauri" ]] || { echo "run 'bun install' in tend/ first — $tauri is missing" >&2; exit 1; }
[[ -f "$native/tauri" ]] || { echo "$native/tauri (the gradle→cli shim) is missing" >&2; exit 1; }
cd "$native"
android="$native/gen/android"
if [[ ! -d "$android" ]]; then
  echo "gen/android is missing — running 'tauri android init'"
  "$tauri" android init --ci
fi
gen_patch_android "$android"
gen_patch_icons "$native" "$tauri"
"$tauri" android build --apk --target aarch64
built="$android/app/build/outputs/apk/universal/release/app-universal-release.apk"
[[ -f "$built" ]] || built="$(find "$android/app/build/outputs/apk" -name '*.apk' | head -1)"
[[ -f "$built" ]] || { echo "no APK under $android/app/build/outputs/apk" >&2; exit 1; }
cp "$built" "$TEND_MOBILE_OUTPUT"
echo "$TEND_MOBILE_OUTPUT"

#!/usr/bin/env bash
# Builds the Tend mobile shell as a release arm64 APK signed with the Android
# debug keystore (installs by file, no store) and copies it to
# dist/Tend-mobile-<date>.apk. Run from anywhere; needs the toolchain in env.sh.
# src-tauri/gen/android is Tauri's output and is not committed: a missing one
# is regenerated here (`tauri android init`) and Tend's edits re-applied
# (gen-patch.sh) — idempotently, so an existing one is patched again for free.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=env.sh
source "$here/env.sh"
# shellcheck source=gen-patch.sh
source "$here/gen-patch.sh"
tauri="$here/../node_modules/.bin/tauri"
[[ -x "$tauri" ]] || { echo "run 'bun install' in tend/ first — $tauri is missing" >&2; exit 1; }
[[ -f "$here/src-tauri/tauri" ]] || { echo "$here/src-tauri/tauri (the gradle→cli shim) is missing" >&2; exit 1; }
cd "$here"
android="$here/src-tauri/gen/android"
if [[ ! -d "$android" ]]; then
  echo "gen/android is missing — running 'tauri android init'"
  "$tauri" android init --ci
fi
gen_patch_android "$android"
gen_patch_icons "$here" "$tauri"
"$tauri" android build --apk --target aarch64 "$@"
built="$android/app/build/outputs/apk/universal/release/app-universal-release.apk"
[[ -f "$built" ]] || built="$(find "$android/app/build/outputs/apk" -name '*.apk' | head -1)"
mkdir -p "$here/dist"
out="$here/dist/Tend-mobile-$(date +%Y%m%d).apk"
cp "$built" "$out"
echo "$out"

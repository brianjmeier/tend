#!/usr/bin/env bash
# Device release builds reuse the native project patches without the local
# Homebrew/personal-team defaults in apps/mobile/env.sh.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
native="$root/native/tend-shell"
tauri="$root/node_modules/.bin/tauri"
# shellcheck source=apps/mobile/gen-patch.sh
source "$root/apps/mobile/gen-patch.sh"
temporary="$(mktemp -d)"
trap 'rm -rf "$temporary"' EXIT
cd "$native"

case "${1:-}" in
  android)
    : "${ANDROID_HOME:?}" "${NDK_HOME:?}" "${ANDROID_KEYSTORE:?}"
    : "${ANDROID_KEY_ALIAS:?}" "${ANDROID_KEYSTORE_PASSWORD:?}" "${ANDROID_KEY_PASSWORD:?}"
    android="$native/gen/android"
    [[ -d "$android" ]] || "$tauri" android init --ci
    gen_patch_android "$android" unsigned
    gen_patch_icons "$native" "$tauri"
    "$tauri" android build --ci --apk
    unsigned="$android/app/build/outputs/apk/universal/release/app-universal-release-unsigned.apk"
    [[ -s "$unsigned" ]] || { echo "Missing universal release APK" >&2; exit 1; }
    # Passwords stay in the environment, never interpolated into command arguments.
    bun "$root/tooling/release/mobile-signing.ts" keystore "$temporary/release.keystore"
    build_tools="$ANDROID_HOME/build-tools/35.0.0"
    "$build_tools/zipalign" -P 16 -f 4 "$unsigned" "$temporary/aligned.apk"
    apk="$android/app/build/outputs/apk/universal/release/app-universal-release.apk"
    "$build_tools/apksigner" sign --ks "$temporary/release.keystore" \
      --ks-key-alias "$ANDROID_KEY_ALIAS" --ks-pass env:ANDROID_KEYSTORE_PASSWORD \
      --key-pass env:ANDROID_KEY_PASSWORD --out "$apk" "$temporary/aligned.apk"
    "$build_tools/apksigner" verify "$apk"
    ;;
  ios)
    : "${APPLE_DEVELOPMENT_TEAM:?}" "${IOS_CERTIFICATE:?}"
    : "${IOS_CERTIFICATE_PASSWORD:?}" "${IOS_MOBILE_PROVISION:?}"
    apple="$native/gen/apple"
    [[ -d "$apple" ]] || "$tauri" ios init --ci
    gen_patch_apple "$apple" "$native"
    gen_patch_icons "$native" "$tauri"
    # Tauri imports the IOS_* certificate/profile into a temporary keychain.
    "$tauri" ios build --ci --target aarch64 --export-method app-store-connect
    ipa="$apple/build/arm64/Tend.ipa"
    [[ -s "$ipa" ]] || { echo "Missing device IPA" >&2; exit 1; }
    unzip -tq "$ipa" >/dev/null
    unzip -q "$ipa" -d "$temporary/ipa"
    app="$temporary/ipa/Payload/Tend.app"
    codesign --verify --deep --strict "$app"
    security cms -D -i "$app/embedded.mobileprovision" > "$temporary/profile.plist"
    bun "$root/tooling/release/mobile-signing.ts" verify-ios "$temporary/profile.plist" "$app/Info.plist"
    ;;
  *) echo "Usage: mobile.sh <android|ios>" >&2; exit 2 ;;
esac

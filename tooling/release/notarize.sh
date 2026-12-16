#!/bin/bash
set -euo pipefail
umask 077

source tooling/release/mac-identity.sh

: "${APPLE_API_ISSUER:?Missing App Store Connect issuer}"
: "${APPLE_API_PRIVATE_KEY:?Missing App Store Connect key}"
export -n APPLE_API_PRIVATE_KEY APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
: "${APPLE_API_KEY_ID:?Missing App Store Connect key ID}"
[[ "$APPLE_API_KEY_ID" =~ ^[A-Z0-9]+$ ]] || exit 1

build=$(jq -er --arg sha "$GITHUB_SHA" --arg version "$VERSION" --arg repo "$DISTRIBUTION" \
  'select(.commit == $sha and .version == $version and .repository == $repo) | .build' .cache/tend/release/built.json)
[[ "$build" =~ ^"${VERSION}"\+[0-9a-f]{12}$ ]] || exit 1
app="$PWD/.cache/tend/build/$build/Tend.app"
[[ "$(cd "$app" && pwd -P)" == "$app" ]] || exit 1

mac_identity
tmp="$mac_tmp"
echo "Signing the daemon and native helper"
sign_mac --entitlements tooling/release/daemon.plist "$app/Contents/MacOS/tend-daemon"
sign_mac "$app/Contents/MacOS/tend-computer"
bash tooling/release/mac-peer.sh "$app"
echo "Signing the Mac application"
sign_mac "$app"
codesign --verify --strict --deep "$app"
ditto -c -k --keepParent "$app" "$tmp/submission.zip"
key="$tmp/AuthKey_$APPLE_API_KEY_ID.p8"
printf '%s\n' "$APPLE_API_PRIVATE_KEY" > "$key"
unset APPLE_API_PRIVATE_KEY

xcrun notarytool submit "$tmp/submission.zip" --key "$key" --key-id "$APPLE_API_KEY_ID" \
  --issuer "$APPLE_API_ISSUER" --wait --timeout 30m --output-format json > "$tmp/submission.json"
jq -e '.status == "Accepted"' "$tmp/submission.json"
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute "$app"

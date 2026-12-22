#!/bin/bash
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1

: "${APPLE_CERTIFICATE:?Missing Developer ID Application certificate}"
: "${APPLE_CERTIFICATE_PASSWORD:?Missing certificate password}"
: "${APPLE_SIGNING_IDENTITY:?Missing Developer ID Application identity}"
: "${APPLE_API_ISSUER:?Missing App Store Connect issuer}"
: "${APPLE_API_PRIVATE_KEY:?Missing App Store Connect key}"
: "${APPLE_API_KEY_ID:?Missing App Store Connect key ID}"
: "${RUNNER_TEMP:?This step runs on a disposable release runner}"
[[ "$APPLE_SIGNING_IDENTITY" == "Developer ID Application: "* ]] || exit 1
[[ "$APPLE_SIGNING_IDENTITY" =~ \(([A-Z0-9]{10})\)$ ]] || exit 1
team=${BASH_REMATCH[1]}
[[ "$APPLE_API_KEY_ID" =~ ^[A-Z0-9]+$ ]] || exit 1

build=$(jq -er --arg sha "$SOURCE" --arg version "$VERSION" --arg repo "$DISTRIBUTION" \
  'select(.commit == $sha and .version == $version and .repository == $repo) | .build' .cache/tend/release/built.json)
[[ "$build" =~ ^"${VERSION}"\+[0-9a-f]{12}$ ]] || exit 1
app="$PWD/.cache/tend/build/$build/Tend.app"
[[ "$(cd "$app" && pwd -P)" == "$app" ]] || exit 1

tmp=$(mktemp -d "$RUNNER_TEMP/tend-sign.XXXXXXXX")
keychain="$tmp/sign.keychain-db"
key="$tmp/AuthKey_$APPLE_API_KEY_ID.p8"
cleanup() {
  if [[ -e "$keychain" ]]; then security delete-keychain "$keychain"; fi
  for secret in "$tmp/identity.p12" "$key"; do
    if [[ -f "$secret" ]]; then unlink "$secret"; fi
  done
}
trap cleanup EXIT
password=$(openssl rand -hex 32)
printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$tmp/identity.p12"
printf '%s\n' "$APPLE_API_PRIVATE_KEY" > "$key"
unset APPLE_CERTIFICATE APPLE_API_PRIVATE_KEY
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$tmp/identity.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
unset APPLE_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"
identities=$(security find-identity -v -p codesigning "$keychain")
if [[ "$identities" != *"\"$APPLE_SIGNING_IDENTITY\""* ]]; then
  echo "APPLE_SIGNING_IDENTITY is not a valid code signing identity in the imported certificate; check that APPLE_CERTIFICATE contains its private key and matching certificate chain." >&2
  exit 1
fi

sign=(codesign --force --options runtime --timestamp --keychain "$keychain" --sign "$APPLE_SIGNING_IDENTITY")
"${sign[@]}" --entitlements tooling/release/daemon.plist "$app/Contents/MacOS/tend-daemon"
"${sign[@]}" --entitlements tooling/release/daemon.plist "$app/Contents/MacOS/tend-runtime"
"${sign[@]}" --entitlements tooling/release/computer.plist "$app/Contents/MacOS/tend-computer"
bun tooling/release/native-peers.ts "$app"
# macOS files the daemon's privacy grants under Tend.app and checks the daemon against the app's requirement.
"${sign[@]}" --requirements "=designated => (identifier \"dev.tend.window\" or identifier \"tend-daemon\") and anchor apple generic and certificate 1[field.1.2.840.113635.100.6.2.6] and certificate leaf[field.1.2.840.113635.100.6.1.13] and certificate leaf[subject.OU] = \"$team\"" "$app"
codesign --verify --strict --deep "$app"
granted=$(codesign --display --requirements - "$app" 2>/dev/null | sed -n 's/^designated => //p')
[[ -n "$granted" ]] || exit 1
codesign --verify --test-requirement="=$granted" "$app/Contents/MacOS/tend-daemon"
ditto -c -k --keepParent "$app" "$tmp/submission.zip"
xcrun notarytool submit "$tmp/submission.zip" --key "$key" --key-id "$APPLE_API_KEY_ID" \
  --issuer "$APPLE_API_ISSUER" --wait --timeout 30m --output-format json > "$tmp/submission.json"
jq -e '.status == "Accepted"' "$tmp/submission.json"
xcrun stapler staple "$app"
xcrun stapler validate "$app"
spctl --assess --type execute "$app"

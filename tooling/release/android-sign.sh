#!/bin/bash
set -euo pipefail
umask 077

: "${ANDROID_HOME:?Missing Android SDK}"
: "${ANDROID_KEYSTORE:?Missing base64 signing keystore}"
: "${ANDROID_KEYSTORE_PASSWORD:?Missing keystore password}"
: "${ANDROID_KEY_PASSWORD:?Missing key password}"
: "${ANDROID_KEY_ALIAS:?Missing key alias}"
: "${ANDROID_CERT_SHA256:?Missing trusted signing certificate fingerprint}"
: "${RUNNER_TEMP:?Use a disposable signing workspace}"
: "${VERSION:?Missing the Android version name}"
: "${BUILD_NUMBER:?Missing the Android version code}"
[[ "$BUILD_NUMBER" =~ ^[1-9][0-9]{0,9}$ && "$BUILD_NUMBER" -le 2100000000 ]] || exit 1
[[ "$ANDROID_CERT_SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || exit 1
tools="$ANDROID_HOME/build-tools/35.0.0"
dir=".cache/tend/phone/android"
src="$dir/unsigned.apk"
dest="$dir/Tend-$BUILD_NUMBER.apk"
[[ -s "$src" && ! -L "$src" && ! -e "$dest" && ! -L "$dest" ]] || exit 1
tmp=$(mktemp -d "$RUNNER_TEMP/tend-apk.XXXXXXXX")
trap 'if [[ -f "$tmp/release.keystore" ]]; then unlink "$tmp/release.keystore"; fi' EXIT
printf '%s' "$ANDROID_KEYSTORE" | openssl base64 -d -A > "$tmp/release.keystore"
unset ANDROID_KEYSTORE

"$tools/zipalign" -P 16 4 "$src" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$tmp/release.keystore" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --out "$tmp/signed.apk" "$tmp/aligned.apk"
if [[ "${TEND_SIGN_PLAY_BUNDLE:-false}" == true ]]; then
  bundle="Tend-$BUILD_NUMBER.aab"
  [[ -s "$dir/unsigned.aab" && ! -L "$dir/unsigned.aab" && ! -e "$dir/$bundle" && ! -L "$dir/$bundle" ]] || exit 1
  jarsigner -sigfile TEND -keystore "$tmp/release.keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD \
    -keypass:env ANDROID_KEY_PASSWORD -signedjar "$tmp/$bundle" "$dir/unsigned.aab" "$ANDROID_KEY_ALIAS"
  jarsigner -verify -strict -keystore "$tmp/release.keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD "$tmp/$bundle" "$ANDROID_KEY_ALIAS"
  cp "$tmp/$bundle" "$dir/$bundle"
  (cd "$dir" && shasum -a 256 "$bundle" > "$bundle.sha256")
fi
unset ANDROID_KEY_PASSWORD ANDROID_KEYSTORE_PASSWORD
"$tools/zipalign" -c -P 16 4 "$tmp/signed.apk"
bash tooling/release/verify-apk.sh "$tmp/signed.apk" "$VERSION" "$BUILD_NUMBER"
cp "$tmp/signed.apk" "$dest"
(cd "$dir" && shasum -a 256 "Tend-$BUILD_NUMBER.apk" > "Tend-$BUILD_NUMBER.apk.sha256")

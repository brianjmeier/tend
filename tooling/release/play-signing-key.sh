#!/bin/bash
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1

: "${ANDROID_KEYSTORE:?Missing base64 signing keystore}"
: "${ANDROID_KEYSTORE_PASSWORD:?Missing keystore password}"
: "${ANDROID_KEY_PASSWORD:?Missing key password}"
: "${ANDROID_KEY_ALIAS:?Missing key alias}"
: "${ANDROID_CERT_SHA256:?Missing trusted signing certificate fingerprint}"
: "${RUNNER_TEMP:?Use a disposable signing workspace}"
[[ "$ANDROID_CERT_SHA256" =~ ^[0-9a-fA-F]{64}$ ]] || exit 1

pepk_url=https://www.gstatic.com/play-apps-publisher-rapid/signing-tool/prod/pepk.jar
pepk_sha256=aaccc0774b240aa5304bdad2a49865e92f229ca73209ecb6eaafe75dc858e24e
google_key=tooling/release/play-encryption-key.pem
google_key_sha256=3bf00abd6def5943222e9fca3291178f337b8a5a5c9563be4512e6f5da773072

tmp=$(mktemp -d "$RUNNER_TEMP/tend-play-key.XXXXXXXX")
out="$RUNNER_TEMP/play"
mkdir -p "$out"
trap 'if [[ -f "$tmp/release.keystore" ]]; then unlink "$tmp/release.keystore"; fi' EXIT

echo "$google_key_sha256  $google_key" | shasum -a 256 -c -
curl -fsSL --proto '=https' -o "$tmp/pepk.jar" "$pepk_url"
echo "$pepk_sha256  $tmp/pepk.jar" | shasum -a 256 -c -

printf '%s' "$ANDROID_KEYSTORE" | openssl base64 -d -A > "$tmp/release.keystore"
unset ANDROID_KEYSTORE
actual=$(keytool -exportcert -rfc -keystore "$tmp/release.keystore" -storepass:env ANDROID_KEYSTORE_PASSWORD -alias "$ANDROID_KEY_ALIAS" |
  openssl x509 -noout -fingerprint -sha256 | cut -d= -f2 | tr -d : | tr '[:upper:]' '[:lower:]')
[[ "$actual" == "$(tr '[:upper:]' '[:lower:]' <<< "$ANDROID_CERT_SHA256")" ]] || { echo "The keystore does not hold the trusted signing certificate" >&2; exit 1; }

java -jar "$tmp/pepk.jar" --keystore="$tmp/release.keystore" --alias="$ANDROID_KEY_ALIAS" \
  --keystore-pass="$ANDROID_KEYSTORE_PASSWORD" --key-pass="$ANDROID_KEY_PASSWORD" \
  --output="$out/encrypted-key.zip" --include-cert --rsa-aes-encryption --encryption-key-path="$google_key"
unset ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD
[[ -s "$out/encrypted-key.zip" ]]
unzip -l "$out/encrypted-key.zip"

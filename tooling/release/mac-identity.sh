#!/bin/bash
# Sourced by the release and its isolated signing check on a fresh hosted Mac.
set -euo pipefail
umask 077

cleanup_mac_identity() {
  local file failed=0
  for file in "$mac_tmp/identity.p12" "$mac_tmp"/AuthKey_*.p8; do
    if [[ -f "$file" ]]; then unlink "$file" || failed=1; fi
  done
  if [[ -e "$mac_keychain" ]]; then security delete-keychain "$mac_keychain" || failed=1; fi
  return "$failed"
}

mac_identity() {
  [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
  : "${RUNNER_TEMP:?Missing the temporary folder on the disposable runner}"
  : "${APPLE_CERTIFICATE:?Missing Developer ID Application certificate}"
  : "${APPLE_CERTIFICATE_PASSWORD:?Missing certificate password}"
  [[ "${APPLE_SIGNING_IDENTITY:?}" == "Developer ID Application: "* ]] || exit 1
  export -n APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD
  mac_tmp=$(mktemp -d "$RUNNER_TEMP/tend-sign.XXXXXXXX")
  mac_keychain="$mac_tmp/sign.keychain-db"
  trap cleanup_mac_identity EXIT
  local password identities
  password=$(openssl rand -hex 32)
  printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$mac_tmp/identity.p12"
  unset APPLE_CERTIFICATE
  echo "Preparing a temporary signing keychain"
  security create-keychain -p "$password" "$mac_keychain"
  security set-keychain-settings -lut 7200 "$mac_keychain"
  security unlock-keychain -p "$password" "$mac_keychain"
  security list-keychains -d user -s "$mac_keychain"
  echo "Importing the Mac identity"
  security import "$mac_tmp/identity.p12" -k "$mac_keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
  unset APPLE_CERTIFICATE_PASSWORD
  unlink "$mac_tmp/identity.p12"
  echo "Granting codesign access to the imported key"
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$mac_keychain" >/dev/null
  echo "Checking the exact valid Developer ID identity"
  identities=$(security find-identity -v -p codesigning "$mac_keychain")
  mac_fingerprint=$(awk -F'"' '$2 == ENVIRON["APPLE_SIGNING_IDENTITY"] { print $1 }' <<<"$identities" | awk '{print $2}')
  if [[ ! "$mac_fingerprint" =~ ^[[:xdigit:]]{40}$ ]]; then
    echo "Expected exactly one valid identity matching APPLE_SIGNING_IDENTITY." >&2
    exit 1
  fi
}

sign_mac() {
  codesign --force --options runtime --timestamp --keychain "$mac_keychain" --sign "$mac_fingerprint" "$@"
}

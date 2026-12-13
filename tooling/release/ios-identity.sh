#!/bin/bash
set -euo pipefail
umask 077
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || exit 1
: "${RUNNER_TEMP:?Missing the temporary directory on the disposable runner}"
: "${GITHUB_ENV:?Missing the runner environment file}"
: "${IOS_CERTIFICATE:?Missing the distribution identity}"
: "${IOS_CERTIFICATE_PASSWORD:?Missing the identity password}"
: "${IOS_MOBILE_PROVISION:?Missing the App Store profile}"
: "${APPLE_DEVELOPMENT_TEAM:?Missing the distribution team}"

tmp=$(mktemp -d "$RUNNER_TEMP/tend-ios.XXXXXXXX")
keychain="$tmp/distribution.keychain-db"
cert="$tmp/ios.p12"
trap 'if [[ -f "$cert" ]]; then unlink "$cert"; fi' EXIT
printf '%s' "$IOS_CERTIFICATE" | base64 -D > "$cert"
unset IOS_CERTIFICATE
id=$(plutil -extract identifier raw -o - native/shell/tauri.conf.json)
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"

install_tend_profile() {
  local profile="$tmp/$1.mobileprovision" plist="$tmp/$1.plist" uuid bundle
  printf '%s' "$2" | base64 -D > "$profile"
  security cms -D -i "$profile" > "$plist"
  uuid=$(plutil -extract UUID raw -o - "$plist")
  [[ "$uuid" =~ ^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}$ ]] || exit 1
  bundle=$(plutil -extract Entitlements.application-identifier raw -o - "$plist")
  [[ "$bundle" == "$APPLE_DEVELOPMENT_TEAM.$3" ]] || exit 1
  [[ "$(plutil -extract Entitlements.beta-reports-active raw -o - "$plist")" == true ]] || exit 1
  cp "$profile" "$profiles/$uuid.mobileprovision"
  printf '%s=%s\n' "$1" "$uuid" >> "$GITHUB_ENV"
}

install_tend_profile APPLE_PROVISIONING_PROFILE "$IOS_MOBILE_PROVISION" "$id"
if [[ -n "${IOS_WIDGET_PROVISION:-}" || -n "${IOS_SHARE_PROVISION:-}" ]]; then
  install_tend_profile APPLE_WIDGET_PROVISIONING_PROFILE "${IOS_WIDGET_PROVISION:?Missing widget profile}" "$id.widget"
  install_tend_profile APPLE_SHARE_PROVISIONING_PROFILE "${IOS_SHARE_PROVISION:?Missing share profile}" "$id.share"
fi
unset IOS_MOBILE_PROVISION IOS_WIDGET_PROVISION IOS_SHARE_PROVISION

password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$cert" -k "$keychain" -P "$IOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
unset IOS_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"

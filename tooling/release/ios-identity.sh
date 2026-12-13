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
profile="$tmp/ios.mobileprovision"
trap 'if [[ -f "$cert" ]]; then unlink "$cert"; fi' EXIT
printf '%s' "$IOS_CERTIFICATE" | base64 -D > "$cert"
printf '%s' "$IOS_MOBILE_PROVISION" | base64 -D > "$profile"
unset IOS_CERTIFICATE IOS_MOBILE_PROVISION
security cms -D -i "$profile" > "$tmp/profile.plist"
uuid=$(plutil -extract UUID raw -o - "$tmp/profile.plist")
[[ "$uuid" =~ ^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{4}-[A-Fa-f0-9]{12}$ ]] || exit 1
id=$(plutil -extract identifier raw -o - native/shell/tauri.conf.json)
bundle=$(plutil -extract Entitlements.application-identifier raw -o - "$tmp/profile.plist")
[[ "$bundle" == "$APPLE_DEVELOPMENT_TEAM.$id" ]] || exit 1
[[ "$(plutil -extract Entitlements.beta-reports-active raw -o - "$tmp/profile.plist")" == true ]] || exit 1
profiles="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
mkdir -p "$profiles"
cp "$profile" "$profiles/$uuid.mobileprovision"

password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 7200 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$cert" -k "$keychain" -P "$IOS_CERTIFICATE_PASSWORD" -T /usr/bin/codesign
unset IOS_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"
printf 'APPLE_PROVISIONING_PROFILE=%s\n' "$uuid" >> "$GITHUB_ENV"

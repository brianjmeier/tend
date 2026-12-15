#!/bin/bash
set -euo pipefail
apk=${1:?} version=${2:?} number=${3:?}
tools=${ANDROID_HOME:?}/build-tools/35.0.0
[[ -s "$apk" && ! -L "$apk" && "${ANDROID_CERT_SHA256:?}" =~ ^[0-9a-fA-F]{64}$ ]] || exit 1
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$number" =~ ^[1-9][0-9]{0,9}$ && "$number" -le 2100000000 ]] || exit 1
certificates=$("$tools/apksigner" verify --print-certs "$apk" | sed -n 's/^Signer #[0-9][0-9]* certificate SHA-256 digest: //p')
[[ "$certificates" == "$(printf '%s' "$ANDROID_CERT_SHA256" | tr 'A-F' 'a-f')" ]] || {
  echo 'Expected exactly one trusted APK signer' >&2
  exit 1
}
badging=$("$tools/aapt2" dump badging "$apk")
field() { sed -n "s/^package:.* $1='\\([^']*\\)'.*/\\1/p" <<<"$badging"; }
[[ "$(field name)" == dev.tend.window && "$(field versionCode)" == "$number" && "$(field versionName)" == "$version" && "$badging" != *"application-debuggable"* ]] || {
  echo "Expected a non-debug Tend APK at $version ($number)" >&2
  exit 1
}

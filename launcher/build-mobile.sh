#!/usr/bin/env bash
# The one public device-release build. Android and iOS build into a hidden
# staging directory; the timestamped release directory appears only after both
# artifacts have succeeded and passed their platform checks.
set -euo pipefail
[[ $# -eq 0 ]] || { echo "the paired mobile build accepts no platform-specific arguments" >&2; exit 2; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
mkdir -p "$here/dist"
staging="$(mktemp -d "$here/dist/.mobile-build.XXXXXX")"

TEND_MOBILE_PAIRED_BUILD=1 \
TEND_MOBILE_OUTPUT="$staging/Tend-mobile.apk" \
  "$here/build-apk.sh"
TEND_MOBILE_PAIRED_BUILD=1 \
TEND_MOBILE_OUTPUT="$staging/Tend-mobile.ipa" \
  "$here/build-ipa.sh"

[[ -s "$staging/Tend-mobile.apk" && -s "$staging/Tend-mobile.ipa" ]] \
  || { echo "the paired mobile build did not produce both artifacts" >&2; exit 1; }
shasum -a 256 "$staging/Tend-mobile.apk" "$staging/Tend-mobile.ipa" \
  > "$staging/SHA256SUMS"

release="$here/dist/Tend-mobile-$(date +%Y%m%d-%H%M%S)"
mv "$staging" "$release"
echo "$release/Tend-mobile.apk"
echo "$release/Tend-mobile.ipa"
echo "$release/SHA256SUMS"

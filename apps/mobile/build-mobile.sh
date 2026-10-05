#!/usr/bin/env bash
set -euo pipefail
[[ $# -eq 0 ]] || { echo "the paired mobile build accepts no platform-specific arguments" >&2; exit 2; }
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
(cd "$here/../.." && bun run tooling/build/prepare-wry-android.ts)
(cd "$here/../.." && bun run build:mobile)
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
# Reverify the entire prepared source after both native builds, before packaging.
(cd "$here/../.." && bun run tooling/build/prepare-wry-android.ts)
cp "$here/../../.cache/native-sources/wry-0.55.1.receipt.json" "$staging/Wry-source-receipt.json"
(cd "$staging" && shasum -a 256 Tend-mobile.apk Tend-mobile.ipa Wry-source-receipt.json > SHA256SUMS)

release="$here/dist/Tend-mobile-$(date +%Y%m%d-%H%M%S)"
mv "$staging" "$release"
echo "$release/Tend-mobile.apk"
echo "$release/Tend-mobile.ipa"
echo "$release/SHA256SUMS"
echo "$release/Wry-source-receipt.json"

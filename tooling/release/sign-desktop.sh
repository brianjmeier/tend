#!/bin/bash
set -euo pipefail
: "${VERSION:?}" "${DISTRIBUTION:?}" "${GITHUB_SHA:?}" "${RUNNER_TEMP:?}" "${APPLE_SIGNING_IDENTITY:?}"
out=".cache/tend/release/v$VERSION"
bun apps/channel/src/release-main.ts sign "$DISTRIBUTION" "$GITHUB_SHA" "$VERSION"
jq -e --arg identity "$APPLE_SIGNING_IDENTITY" '.signedBy == $identity' .cache/tend/release/signed.json
for target in linux-x64 linux-arm64; do
  asset="$out/Tend-$VERSION-$target.tar.gz"
  mv "$RUNNER_TEMP/$target/new/update.tar.gz" "$asset"
  [[ -s "$asset" && ! -L "$asset" ]] || exit 1
  bun node_modules/.bin/tauri signer sign "$asset"
done
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
bun tooling/release/desktop.ts assemble "$out"
(cd "$out" && shasum -a 256 latest.json ./*.tar.gz ./*.sig > SHA256SUMS)

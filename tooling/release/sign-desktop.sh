#!/bin/bash
set -euo pipefail
: "${VERSION:?}" "${DISTRIBUTION:?}" "${SOURCE:?}" "${RUNNER_TEMP:?}" "${APPLE_MODE:?}"
out=".cache/tend/release/v$VERSION"
case "$APPLE_MODE" in
  signed) stage=sign; expected=${APPLE_SIGNING_IDENTITY:?} ;;
  unsigned) stage=sign-adhoc; expected=adhoc ;;
  *) exit 1 ;;
esac
bun apps/channel/src/release-main.ts "$stage" "$DISTRIBUTION" "$SOURCE" "$VERSION"
jq -e --arg identity "$expected" '.signedBy == $identity' .cache/tend/release/signed.json
for target in linux-x64 linux-arm64; do
  asset="$out/Tend-$VERSION-$target.tar.gz"
  mv "$RUNNER_TEMP/$target/native/update.tar.gz" "$asset"
  [[ -s "$asset" && ! -L "$asset" ]] || exit 1
  bun node_modules/.bin/tauri signer sign "$asset"
done
for target in macos-arm64 linux-x64 linux-arm64; do
  peer="$RUNNER_TEMP/$target.tar.gz"
  [[ -s "$peer" && ! -L "$peer" ]] || exit 1
  mv "$peer" "$out/$target.tar.gz"
done
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
bun tooling/release/desktop.ts assemble "$out"
(cd "$out" && shasum -a 256 latest.json ./*.tar.gz ./*.sig > SHA256SUMS)

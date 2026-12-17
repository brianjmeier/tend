#!/bin/bash
set -euo pipefail
: "${VERSION:?}" "${DISTRIBUTION:?}" "${GITHUB_SHA:?}" "${RUNNER_TEMP:?}" "${APPLE_MODE:?}"
out=".cache/tend/release/v$VERSION"
case "$APPLE_MODE" in
  signed) stage=sign; expected=${APPLE_SIGNING_IDENTITY:?} ;;
  unsigned) stage=sign-adhoc; expected=adhoc ;;
  *) exit 1 ;;
esac
bun apps/channel/src/release-main.ts "$stage" "$DISTRIBUTION" "$GITHUB_SHA" "$VERSION"
jq -e --arg identity "$expected" '.signedBy == $identity' .cache/tend/release/signed.json
for target in linux-x64 linux-arm64; do
  asset="$out/Tend-$VERSION-$target.tar.gz"
  mv "$RUNNER_TEMP/$target/new/update.tar.gz" "$asset"
  [[ -s "$asset" && ! -L "$asset" ]] || exit 1
  bun node_modules/.bin/tauri signer sign "$asset"
  if [[ -f "$RUNNER_TEMP/$target/new/daemon.tar.gz" ]]; then
    mv "$RUNNER_TEMP/$target/new/daemon.tar.gz" "$out/$target.tar.gz"
    [[ -s "$out/$target.tar.gz" && ! -L "$out/$target.tar.gz" ]] || exit 1
  fi
done
if [[ -f "$RUNNER_TEMP/linux-x64/new/mac-daemon.tar.gz" ]]; then
  mv "$RUNNER_TEMP/linux-x64/new/mac-daemon.tar.gz" "$out/macos-arm64.tar.gz"
  [[ -s "$out/macos-arm64.tar.gz" && ! -L "$out/macos-arm64.tar.gz" ]] || exit 1
fi
unset TAURI_SIGNING_PRIVATE_KEY TAURI_SIGNING_PRIVATE_KEY_PASSWORD
bun tooling/release/desktop.ts assemble "$out"
(cd "$out" && shasum -a 256 latest.json ./*.tar.gz ./*.sig > SHA256SUMS)

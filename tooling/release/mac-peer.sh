#!/bin/bash
set -euo pipefail
# The portable runtime doubles as the standalone linked daemon.
app=${1:?}
resources="$app/Contents/Resources"
ships="$resources/ships"
[[ -f "$ships/manifest.json" && ! -L "$ships/manifest.json" && -d "$resources/code" ]] || exit 1
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
archive="$tmp/macos-arm64.tar.gz"
cp "$app/Contents/MacOS/tend-runtime" "$tmp/tend-daemon"
tar -czf "$archive" --no-mac-metadata -C "$tmp" ./tend-daemon -C "$resources" ./code
tar -xOzf "$archive" ./tend-daemon | cmp "$app/Contents/MacOS/tend-runtime" -
digest=$(shasum -a 256 "$archive" | cut -d' ' -f1)
length=$(stat -f '%z' "$archive")
jq -e --arg digest "$digest" --argjson length "$length" '
  def mac: .system == "macos-arm64" and .path == "macos-arm64.tar.gz";
  select([.archives[] | select(mac)] | length == 1)
  | (.archives[] | select(mac)) |= (.sha256 = $digest | .bytes = $length)
' "$ships/manifest.json" >"$ships/signed.json"
mv "$ships/signed.json" "$ships/manifest.json"

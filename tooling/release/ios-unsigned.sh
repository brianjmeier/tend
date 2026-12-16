#!/bin/bash
set -euo pipefail
umask 077
: "${VERSION:?}" "${BUILD_NUMBER:?}"
[[ "$(uname -sm)" == 'Darwin arm64' && "$BUILD_NUMBER" =~ ^[1-9][0-9]{0,9}$ ]] || exit 1
out="$PWD/.cache/tend/phone/ios-unsigned"
mkdir -p "$out"
file="Tend-$BUILD_NUMBER-unsigned.ipa"
rm -f "$out/$file" "$out/$file.sha256"
temp=$(mktemp -d "$out/staging.XXXXXXXX")
trap 'rm -rf -- "$temp"' EXIT
clean=(env -i HOME="$HOME" PATH="$PATH" USER="$USER" TMPDIR="${TMPDIR:-/tmp}" VERSION="$VERSION" BUILD_NUMBER="$BUILD_NUMBER")
for var in CARGO_BUILD_JOBS CARGO_INCREMENTAL CARGO_PROFILE_RELEASE_DEBUG; do
  if [[ -n "${!var:-}" ]]; then clean+=("$var=${!var}"); fi
done
"${clean[@]}" bun run build:page
app=$("${clean[@]}" bun tooling/release/ios-unsigned.ts build)
[[ -d "$app" && ! -L "$app" ]] || exit 1
mkdir "$temp/Payload"
ditto --noextattr --noqtn "$app" "$temp/Payload/Tend.app"
(cd "$temp" && COPYFILE_DISABLE=1 zip -qyr "$file" Payload && unzip -q "$file" -d check)
"${clean[@]}" bun tooling/release/ios-unsigned.ts verify "$temp/check/Payload/Tend.app"
(cd "$temp" && shasum -a 256 "$file" >"$file.sha256" && shasum -a 256 -c "$file.sha256")
mv "$temp/$file" "$temp/$file.sha256" "$out/"
echo "Unsigned iOS device build: $out/$file"

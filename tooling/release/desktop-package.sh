#!/bin/bash
set -euo pipefail
pack_script=$(cd "$(dirname "$0")" && pwd)/build-desktop.sh
: "${TARGET:?}" "${CURRENT:?}" "${VERSION:?}" "${RUNNER_TEMP:?}" "${RELEASE:?}" "${PUBLISHED:?}"
case "$TARGET" in
  macos-arm64) app=Tend.app; suffix=macos-arm64.app.tar.gz; bin=Contents/MacOS ;;
  linux-x64|linux-arm64) app=Tend; suffix=$TARGET.tar.gz; bin=bin ;;
  *) exit 1 ;;
esac
export COPYFILE_DISABLE=1
if [[ "$RELEASE" == true ]]; then
  changes=$(git status --porcelain)
  [[ -z "$changes" ]] || exit 1
fi
previous="$RUNNER_TEMP/current"
[[ "$(git -C "$previous" rev-parse HEAD)" == "${BASELINE:?}" ]] || exit 1
mkdir -p "$PWD/.cache/cargo" "$previous/.cache"
if [[ ! -e "$previous/.cache/cargo" && ! -L "$previous/.cache/cargo" ]]; then
  ln -s "$PWD/.cache/cargo" "$previous/.cache/cargo"
fi
out="$RUNNER_TEMP/$TARGET"
mkdir -p "$out/old" "$out/new"
if [[ "$PUBLISHED" == true || "$RELEASE" == true ]]; then
  bun tooling/release/desktop.ts key > "$out/old/pubkey"
fi
if [[ "$PUBLISHED" == true ]]; then
  (cd "$previous" && bun run build:page)
  url="https://github.com/$DISTRIBUTION/releases/download/v$CURRENT/Tend-$CURRENT-$suffix"
  for ext in '' .sig; do curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "$url$ext" -o "$out/current.tar.gz$ext"; done
  bun tooling/release/desktop.ts verify "$out/current.tar.gz"
  tar -xzf "$out/current.tar.gz" -C "$out/old"
  rm "$out/current.tar.gz" "$out/current.tar.gz.sig"
else
  (cd "$previous" && bash "$pack_script")
  old=("$previous"/.cache/tend/build/"$CURRENT"+*)
  [[ ${#old[@]} == 1 && -d "${old[0]}/$app" ]] || exit 1
  mv "${old[0]}/$app" "$out/old/"
  # The first Mac build shipped the Linux peer, but kept its Mac peer beside the app.
  if [[ "$TARGET" == macos-arm64 ]]; then
    for file in manifest.json macos-arm64 macos-arm64.tar.gz code; do mv "${old[0]}/$file" "$out/old/"; done
  fi
fi
if [[ "$PUBLISHED" == true ]]; then
  LC_ALL=C grep -Fa -q "https://github.com/$DISTRIBUTION/releases/latest/download/latest.json" "$out/old/$app/$bin/tend-window"
  LC_ALL=C grep -Fa -q -f "$out/old/pubkey" "$out/old/$app/$bin/tend-window"
else
  [[ "$CURRENT" == 0.0.0 ]] || exit 1
  echo "The rehearsal fixture has no public trust root. Exercising a first installation with data retained."
fi
if [[ "$RELEASE" != true ]]; then
  bash "$pack_script"
elif [[ "$TARGET" == macos-arm64 ]]; then
  bun apps/channel/src/release-main.ts build "$DISTRIBUTION" "$GITHUB_SHA" "$VERSION"
  cp .cache/tend/release/built.json "$out/"
else
  bun run build:page
  bun tooling/release/desktop.ts linux
fi
new=(.cache/tend/build/"$VERSION"+*)
[[ ${#new[@]} == 1 && -d "${new[0]}/$app" ]] || exit 1
mv "${new[0]}/$app" "$out/new/"
bun tooling/release/requests-beside.ts "$previous" "$out/old"
bun tooling/release/requests-beside.ts "$PWD" "$out/new"
if [[ "$TARGET" == linux-* && -f "${new[0]}/$TARGET.tar.gz" ]]; then
  cp "${new[0]}/$TARGET.tar.gz" "$out/new/daemon.tar.gz"
fi
if [[ "$TARGET" == linux-x64 && -f "${new[0]}/macos-arm64.tar.gz" ]]; then
  cp "${new[0]}/macos-arm64.tar.gz" "$out/new/mac-daemon.tar.gz"
fi
new_id=$("$out/new/$app/$bin/tend-daemon" --version)
[[ "$new_id" == "$(basename "${new[0]}")" ]] || exit 1
tar -czf "$out/new/update.tar.gz" -C "$out/new" "$app"
# The installed updater decides what it can accept. The Linux fixture
# predates self-update, so only that transition uses an external installer.
source_dir=$previous
if [[ "$TARGET" == linux-* && "$CURRENT" == 0.0.0 && "$PUBLISHED" == false ]]; then
  grep -q 'Err(LINUX_UPDATES.into())' "$previous/native/shell/src/platform/linux.rs"
  echo 'Linux 0.0.0 requires an external upgrade. Exercising the signed installer against its running profile.'
  source_dir=$PWD
elif [[ ! -e "$previous/native/shell/examples/upgrade.rs" ]]; then
  [[ "$CURRENT" == 0.0.0 ]] || exit 1
  mkdir -p "$previous/native/shell/examples"
  cp native/shell/examples/upgrade.rs "$previous/native/shell/examples/"
fi
(cd "$source_dir" && cargo build --release --locked --manifest-path native/shell/Cargo.toml --example upgrade --target-dir .cache/cargo)
cp "$source_dir/.cache/cargo/release/examples/upgrade" "$out/driver"
# Transport both versions, executable mode bits and test runner together.
tar -cf "$RUNNER_TEMP/$TARGET.tar" -C "$out" .
(cd "$RUNNER_TEMP" && shasum -a 256 "$TARGET.tar" > "$TARGET.tar.sha256")

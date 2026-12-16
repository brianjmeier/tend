#!/bin/bash
set -euo pipefail
: "${BASE_DIR:?}" "${CURRENT:?}" "${VERSION:?}" "${OLD_NUMBER:?}" "${BUILD_NUMBER:?}"

build_mask=$(umask)
here=$(cd "$(dirname "$0")" && pwd)

# The simulator CLI otherwise gives both apps version 1.0.0. Use the same version and
# bundle number inputs as the distribution build, before Xcode generates the project.
build_sim() (
  umask "$build_mask"
  if [[ "$1" != "$PWD" ]]; then
    mkdir -p "$PWD/.cache/cargo" "$1/.cache"
    if [[ ! -e "$1/.cache/cargo" && ! -L "$1/.cache/cargo" ]]; then
      ln -s "$PWD/.cache/cargo" "$1/.cache/cargo"
    fi
  fi
  cd "$1"
  config=native/shell/tauri.ios.conf.json
  saved=$(mktemp)
  log=$(mktemp)
  cp "$config" "$saved"
  trap 'cp "$saved" "$config"; rm -f "$saved" "$log"' EXIT
  jq --arg version "$2" --arg number "$3" '.version=$version | .bundle.iOS.bundleVersion=$number' "$saved" > "$config"
  if ! bun run build:phone-sim 2>&1 | tee "$log"; then
    grep -qE 'Xcode Simulator SDK [0-9.]+ is not installed' "$log" || exit 1
    xcrun --sdk iphonesimulator --show-sdk-path
    bash "$here/ios-simulator.sh" "$2" "$3"
  fi
)

build_apps() {
  build_sim "$BASE_DIR" "$CURRENT" "$OLD_NUMBER"
  build_sim "$PWD" "$VERSION" "$BUILD_NUMBER"
}

app=native/shell/gen/apple/build/arm64-sim/Tend.app
if (( $# )); then
  case "$1" in
    old) build_sim "$BASE_DIR" "$CURRENT" "$OLD_NUMBER"; source_dir="$BASE_DIR" ;;
    new) build_sim "$PWD" "$VERSION" "$BUILD_NUMBER"; source_dir="$PWD" ;;
    *) exit 2 ;;
  esac
  archive="sim-$1.tar.gz"
  COPYFILE_DISABLE=1 tar -czf "${RUNNER_TEMP:?}/$archive" -C "$source_dir/${app%/*}" Tend.app
  (cd "$RUNNER_TEMP" && shasum -a 256 "$archive" > "$archive.sha256")
  exit 0
fi

# shellcheck source=tooling/release/mobile-upgrade.sh
source "$here/mobile-upgrade.sh" ios "$BASE_DIR/$app" "$PWD/$app" "$CURRENT" "$VERSION"
run_ios build_apps

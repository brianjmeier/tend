#!/bin/bash
set -euo pipefail

build_mask=$(umask)
here=$(cd "$(dirname "$0")" && pwd)

build_ui_runner_bundle() (
  umask 077
  : "${RUNNER_TEMP:?}"
  cache="${TEND_IOS_UI_CACHE:-$PWD/.cache/tend/ios-ui-runner}"
  scratch=$(mktemp -d "$RUNNER_TEMP/tend-ios-ui-runner.XXXXXXXX")
  trap 'rm -rf -- "$scratch"' EXIT
  mkdir -p "$cache"

  if [[ -x "$cache/mobile-ios" && ! -L "$cache/mobile-ios" ]]; then
    cp "$cache/mobile-ios" "$scratch/mobile-ios"
    echo "ios-upgrade: reused cached simulator helper"
  else
    xcrun swiftc -O -o "$scratch/mobile-ios" "$here/mobile-ios.swift"
    cp "$scratch/mobile-ios" "$cache/mobile-ios.tmp.$$"
    mv "$cache/mobile-ios.tmp.$$" "$cache/mobile-ios"
  fi

  reused=false
  if [[ -d "$cache/Products" && ! -L "$cache/Products" ]]; then
    found=("$cache/Products/"*.xctestrun)
    runner="$cache/Products/Debug-iphonesimulator/PairingTests-Runner.app"
    if [[ ${#found[@]} == 1 && -f "${found[0]}" && ! -L "${found[0]}" &&
          -x "$runner/PairingTests-Runner" && -x "$runner/PlugIns/PairingTests.xctest/PairingTests" ]]; then
      reused=true
      echo "ios-upgrade: reused cached iOS UI runner"
    fi
  fi
  if [[ "$reused" != true ]]; then
    mkdir "$scratch/ui"
    cp "$here/pairing/"{Pairing.swift,PairingInput.swift,EntryTests.swift,project.yml} "$scratch/ui/"
    (cd "$scratch/ui" && xcodegen generate && xcodebuild -quiet -project PairingGate.xcodeproj -scheme PairingGate \
      -derivedDataPath "$scratch/tests" -destination 'generic/platform=iOS Simulator' ARCHS="$(uname -m)" build-for-testing)
    spec=("$scratch/tests/Build/Products/"*.xctestrun)
    [[ ${#spec[@]} == 1 && -f "${spec[0]}" ]] || exit 1
    "$scratch/mobile-ios" preflight "${spec[0]}"
    rm -rf "$cache/Products.tmp.$$"
    cp -a "$scratch/tests/Build/Products" "$cache/Products.tmp.$$"
    rm -rf "$cache/Products"
    mv "$cache/Products.tmp.$$" "$cache/Products"
  fi

  archive="ios-ui-runner.tar.gz"
  COPYFILE_DISABLE=1 tar -czf "$RUNNER_TEMP/$archive" -C "$cache" mobile-ios Products
  (cd "$RUNNER_TEMP" && shasum -a 256 "$archive" > "$archive.sha256")
)

if [[ "${1:-}" == ui-runner ]]; then
  build_ui_runner_bundle
  exit 0
fi

: "${BASE_DIR:?}" "${CURRENT:?}" "${VERSION:?}" "${OLD_NUMBER:?}" "${BUILD_NUMBER:?}"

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

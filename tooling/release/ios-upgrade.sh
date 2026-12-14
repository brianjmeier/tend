#!/bin/bash
set -euo pipefail
: "${BASE_DIR:?}" "${CURRENT:?}" "${VERSION:?}" "${OLD_NUMBER:?}" "${BUILD_NUMBER:?}"

# The simulator CLI otherwise gives both apps version 1.0.0. Use the same version and
# bundle number inputs as the distribution build, before Xcode generates the project.
build_sim() (
  cd "$1"
  config=native/shell/tauri.ios.conf.json
  saved=$(mktemp)
  cp "$config" "$saved"
  trap 'cp "$saved" "$config"; rm -f "$saved"' EXIT
  jq --arg version "$2" --arg number "$3" '.version=$version | .bundle.iOS.bundleVersion=$number' "$saved" > "$config"
  bun run build:phone-sim
)
build_sim "$BASE_DIR" "$CURRENT" "$OLD_NUMBER"
build_sim "$PWD" "$VERSION" "$BUILD_NUMBER"
app=native/shell/gen/apple/build/arm64-sim/Tend.app
bash tooling/release/mobile-upgrade.sh ios "$BASE_DIR/$app" "$PWD/$app" "$CURRENT" "$VERSION"

#!/usr/bin/env bash
# Thin launchers shared by local mobile builds, release automation and native QA.
# Idempotent project edits live in tooling/build/mobile-project.ts.
set -euo pipefail

TEND_MOBILE_PATCHER="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/tooling/build/mobile-project.ts"

gen_patch_icons() {
  local native="$1" tauri="$2"
  local source="$native/icons/icon-1024.png"
  [[ -f "$source" ]] || { echo "gen-patch: $source is missing — the Tend icon source moved; update gen-patch.sh" >&2; return 1; }
  (cd "$native" && "$tauri" icon "$source" >/dev/null)
  echo "gen-patch: icons ok (Tend leaf from $(basename "$source"))"
}

gen_patch_android() {
  bun run "$TEND_MOBILE_PATCHER" android "$1" "${2:-debug}"
}

gen_patch_apple() {
  bun run "$TEND_MOBILE_PATCHER" apple "$1"
  (cd "$1" && xcodegen generate --spec project.yml --quiet)
}

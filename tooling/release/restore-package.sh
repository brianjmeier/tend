#!/bin/bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${TARGET:?}"
case "$TARGET" in macos-arm64|linux-x64|linux-arm64) ;; *) exit 1 ;; esac
cd "$RUNNER_TEMP"
[[ -s "$TARGET.tar" && ! -L "$TARGET.tar" ]] || exit 1
shasum -a 256 -c "$TARGET.tar.sha256"
mkdir "$TARGET"
tar -xzf "$TARGET.tar" -C "$TARGET"
rm "$TARGET.tar"

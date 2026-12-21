#!/bin/bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && "$(uname -s)" == Darwin ]] || exit 1
bash tooling/release/xcode.sh

# Tauri otherwise tries to provision these from its restricted build subprocess.
missing=()
command -v xcodegen >/dev/null || missing+=(xcodegen)
command -v idevice_id >/dev/null || missing+=(libimobiledevice)
command -v ios-deploy >/dev/null || missing+=(ios-deploy)
if (( ${#missing[@]} )); then
  HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 brew install --formula "${missing[@]}"
fi
for program in xcodegen idevice_id ios-deploy pod; do
  command -v "$program"
done

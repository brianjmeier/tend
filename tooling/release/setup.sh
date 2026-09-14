#!/usr/bin/env bash
# Toolchain provisioning for disposable GitHub-hosted runners only.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == "true" ]] || { echo "Provisioning is only for GitHub Actions runners" >&2; exit 1; }
case "${1:-}" in
  macos-arm64|macos-x64) ;;
  linux-x64|linux-arm64)
    sudo apt-get update
    sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file \
      libxdo-dev libssl-dev librsvg2-dev libayatana-appindicator3-dev patchelf libfuse2
    ;;
  android)
    sdkmanager "platform-tools" "platforms;android-36" "build-tools;35.0.0" "ndk;27.2.12479018"
    rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android
    echo "NDK_HOME=$ANDROID_HOME/ndk/27.2.12479018" >> "$GITHUB_ENV"
    echo "ANDROID_NDK_HOME=$ANDROID_HOME/ndk/27.2.12479018" >> "$GITHUB_ENV"
    ;;
  ios)
    command -v xcodegen >/dev/null || brew install xcodegen
    rustup target add aarch64-apple-ios
    ;;
  *) echo "Unknown release target: ${1:-}" >&2; exit 2 ;;
esac

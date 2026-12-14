#!/bin/bash
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}" "${CURRENT:?}" "${VERSION:?}" "${OLD_NUMBER:?}" "${BUILD_NUMBER:?}"
tools=$ANDROID_HOME/build-tools/35.0.0
rehearsal="$RUNNER_TEMP/apk-test"
hosted=false
if [[ "$1" == rehearse && "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]; then
  [[ "$PWD" == "${GITHUB_WORKSPACE:?}" && "${BASE_DIR:?}" == "$RUNNER_TEMP/current" ]] || exit 1
  mkdir "$rehearsal"
  hosted=true
else
  mkdir -p "$rehearsal"
fi
if [[ "$1" == signed ]]; then
  : "${DISTRIBUTION:?}" "${ANDROID_CERT_SHA256:?}"
  if [[ "${PUBLISHED:?}" == true ]]; then
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 3 "https://github.com/$DISTRIBUTION/releases/download/v$CURRENT/Tend-$OLD_NUMBER.apk" -o "$rehearsal/old.apk"
  else
    cp ".cache/tend/phone/android/Tend-$OLD_NUMBER.apk" "$rehearsal/old.apk"
  fi
  cp "$RUNNER_TEMP/phone-android/Tend-$BUILD_NUMBER.apk" "$rehearsal/new.apk"
  for build in old new; do
    cert=$("$tools/apksigner" verify --print-certs "$rehearsal/$build.apk" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p')
    [[ "$cert" == "$(printf '%s' "$ANDROID_CERT_SHA256" | tr 'A-F' 'a-f')" && -n "$cert" ]] || exit 1
  done
elif [[ "$1" == rehearse ]]; then
  : "${BASE_DIR:?}"
  keytool -genkeypair -keystore "$rehearsal/key.jks" -storepass disposable -keypass disposable -keyalg RSA -alias ci -dname "CN=Tend upgrade test" -validity 1
  trap 'rm -f "$rehearsal/key.jks"' EXIT
  builder=$PWD/tooling/release/build-apk.sh
  check_parents() {
    local parent
    for parent in .cache native native/shell native/shell/gen; do
      [[ ! -L "$parent" ]] || exit 1
    done
  }
  build_apk() (
    cd "$1"
    if [[ "$hosted" == true ]]; then
      [[ "$(pwd -P)" == "$1" ]] || exit 1
      check_parents
      for output in .cache native/shell/gen; do
        if [[ -e "$output" || -L "$output" ]]; then
          echo "Expected a fresh runner checkout, found $output" >&2
          exit 1
        fi
      done
    fi
    bun run build:page
    bash "$builder" "$2"
    "$tools/zipalign" -P 16 4 .cache/tend/phone/android/unsigned.apk "$rehearsal/$3-aligned.apk"
    "$tools/apksigner" sign --ks "$rehearsal/key.jks" --ks-pass pass:disposable --out "$rehearsal/$3.apk" "$rehearsal/$3-aligned.apk"
    if [[ "$hosted" == true ]]; then
      # Only the APKs are needed once this checkout has finished building.
      check_parents
      rm -rf -- .cache/cargo native/shell/gen/android
      rm -f -- "$rehearsal/$3-aligned.apk"
      df -h "$RUNNER_TEMP"
    fi
  )
  build_apk "$BASE_DIR" "$OLD_NUMBER" old
  build_apk "$PWD" "$BUILD_NUMBER" new
  if [[ "$hosted" == true ]]; then
    sdkmanager emulator "system-images;android-35;google_apis;x86_64"
  fi
else
  exit 2
fi
bash tooling/release/mobile-upgrade.sh android "$rehearsal/old.apk" "$rehearsal/new.apk" "$CURRENT" "$VERSION"

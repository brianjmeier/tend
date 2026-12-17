#!/bin/bash
set -euo pipefail
umask 077
if [[ "${GITHUB_ACTIONS:-}" != true || "${RUNNER_ENVIRONMENT:-}" != github-hosted ]]; then
  echo "A disposable GitHub-hosted runner is required" >&2
  exit 1
fi
: "${RUNNER_TEMP:?}" "${TARGET:?}" "${CURRENT:?}" "${VERSION:?}"
case "$(uname -sm)" in
  'Darwin arm64') target=macos-arm64; suffix=macos-arm64.app.tar.gz ;;
  'Linux x86_64') target=linux-x64; suffix=linux-x64.tar.gz ;;
  'Linux aarch64') target=linux-arm64; suffix=linux-arm64.tar.gz ;;
  *) exit 1 ;;
esac
[[ "$target" == "$TARGET" && "$(id -u)" != 0 ]] || exit 1

dir=$RUNNER_TEMP/$TARGET
out=$RUNNER_TEMP/signed
archive=$out/Tend-$VERSION-$suffix
(cd "$out" && shasum -a 256 -c SHA256SUMS)
bun tooling/release/desktop.ts verify "$archive"
mkdir "$dir/signed"
cp "$archive" "$dir/signed/update.tar.gz"
cp "$archive.sig" "$dir/signed/signature"
cp "$out/latest.json" "$dir/signed/"
tar -xzf "$archive" -C "$dir/signed"
bun tooling/release/requests-beside.ts "$PWD" "$dir/signed"
runner=(python3 tooling/release/desktop-upgrade.py "$dir/old" "$dir/signed" "$CURRENT" "$VERSION" "$dir/driver")
if [[ "$TARGET" == macos-arm64 ]]; then
  "${runner[@]}"
else
  XDG_RUNTIME_DIR="/run/user/$(id -u)"
  export XDG_RUNTIME_DIR
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
  [[ -S "$XDG_RUNTIME_DIR/bus" ]] || exit 1
  xvfb-run -a "${runner[@]}" --systemd
fi
bun tooling/release/linked-upgrade.ts "$dir/old" "$dir/signed" --transport ssh

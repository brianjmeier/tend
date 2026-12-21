#!/bin/bash
set -euo pipefail
pack_script=$(cd "$(dirname "$0")" && pwd)/build-desktop.sh
: "${RUNNER_TEMP:?}" "${TARGET:?}" "${VERSION:?}"
[[ "${GITHUB_ACTIONS:-}" == true && "$PWD" == "${GITHUB_WORKSPACE:?}" ]] || exit 1
case "$TARGET" in
  macos-arm64) app=Tend.app ;;
  linux-x64|linux-arm64) app=Tend ;;
  *) exit 1 ;;
esac
fixture=$RUNNER_TEMP/$TARGET
[[ -d "$fixture/new/$app" ]] || exit 1

# The first transition exercises the installed updater. This one exercises
# the candidate's own updater before anyone has to rely on it.
cargo build --release --locked --manifest-path native/shell/Cargo.toml --example upgrade --target-dir .cache/cargo
dir=$(mktemp -d "$RUNNER_TEMP/tend-next-XXXXXXXX")
git clone --quiet --local "$PWD" "$dir"
ln -s "$PWD/node_modules" "$dir/node_modules"
next=$(cd "$dir" && bun tooling/release/upgrade.ts next "$VERSION")
[[ "$next" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
mkdir -p "$dir/.cache"
ln -s "$PWD/.cache/cargo" "$dir/.cache/cargo"
cp .cache/cargo/release/examples/upgrade "$dir/.cache/driver"
(
  cd "$dir"
  git -c user.name='Upgrade rehearsal' -c user.email='ci@tend.invalid' -c commit.gpgsign=false commit --quiet -m "CI only: test leaving the candidate" -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock
  bash "$pack_script"
)
made=("$dir"/.cache/tend/build/"$next"+*)
[[ ${#made[@]} == 1 && -d "${made[0]}/$app" ]] || exit 1
after=$dir/.cache/next
mkdir "$after"
mv "${made[0]}/$app" "$after/"
bun tooling/release/requests-beside.ts "$PWD" "$after"
COPYFILE_DISABLE=1 tar -czf "$after/update.tar.gz" -C "$after" "$app"
linked_log=$(mktemp "$RUNNER_TEMP/tend-linked-forward.XXXXXXXX")
trap 'rm -f "$linked_log"' EXIT
bun tooling/release/linked-upgrade.ts "$fixture/new" "$after" --transport ssh >"$linked_log" 2>&1 &
linked_pid=$!
probe=(python3 tooling/release/desktop-upgrade.py "$fixture/new" "$after" "$VERSION" "$next" "$dir/.cache/driver")
desktop_status=0
if [[ "$TARGET" == macos-arm64 ]]; then
  "${probe[@]}" || desktop_status=$?
else
  dbus-run-session -- xvfb-run -a "${probe[@]}" || desktop_status=$?
fi
linked_status=0
wait "$linked_pid" || linked_status=$?
cat "$linked_log"
if (( desktop_status != 0 )); then exit "$desktop_status"; fi
if (( linked_status != 0 )); then exit "$linked_status"; fi

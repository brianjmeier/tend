#!/bin/bash
set -euo pipefail
umask 077
: "${RUNNER_TEMP:?}" "${TARGET:?}" "${CURRENT:?}" "${VERSION:?}" "${REMOTE_HOST:?}" "${REMOTE_KEY:?}" "${REMOTE_KNOWN_HOSTS:?}"
[[ "$REMOTE_HOST" =~ ^[a-zA-Z_][a-zA-Z0-9_-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]] || exit 1

# Allow only the disposable upgrade account in the protected environment.
case "$TARGET" in
  macos-arm64) suffix=macos-arm64.app.tar.gz ;;
  linux-x64|linux-arm64) suffix="$TARGET.tar.gz" ;;
  *) exit 1 ;;
esac
dir=$RUNNER_TEMP/$TARGET
out=$RUNNER_TEMP/signed
archive=$out/Tend-$VERSION-$suffix
(cd "$out" && shasum -a 256 -c SHA256SUMS)
mkdir "$dir/signed"
cp "$archive" "$dir/signed/update.tar.gz"
cp "$archive.sig" "$dir/signed/signature"
cp "$out/latest.json" "$dir/signed/"
bun tooling/release/desktop.ts verify "$archive"
tar -xzf "$archive" -C "$dir/signed"
cp tooling/release/desktop-upgrade.py tooling/release/personal_upgrade.py "$dir/"
bun build tooling/release/linked-upgrade.ts --target=bun --outfile "$dir/linked.js"
bun build tests/tracer/stand-in.ts --target=bun --outfile "$dir/stand-in.ts"
tmp=$(mktemp -d "$RUNNER_TEMP/ssh.XXXXXXXX")
remote=""
ssh_remote() {
  ssh -T -F /dev/null -o BatchMode=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=30 \
    -o UserKnownHostsFile="$tmp/known_hosts" -o GlobalKnownHostsFile=/dev/null -i "$tmp/key" "$REMOTE_HOST" "$@"
}
cleanup() {
  if [[ "$remote" =~ ^/tmp/tend-gate\.[a-zA-Z0-9]{8}$ ]]; then ssh_remote "rm -rf -- $remote"; fi
  rm -f "$tmp/key" "$tmp/known_hosts"
}
trap cleanup EXIT
printf '%s\n' "$REMOTE_KNOWN_HOSTS" > "$tmp/known_hosts"
printf '%s\n' "$REMOTE_KEY" > "$tmp/key"
unset REMOTE_KEY REMOTE_KNOWN_HOSTS
remote=$(ssh_remote 'umask 077; mktemp -d /tmp/tend-gate.XXXXXXXX')
[[ "$remote" =~ ^/tmp/tend-gate\.[a-zA-Z0-9]{8}$ ]] || exit 1
COPYFILE_DISABLE=1 tar -cf - -C "$dir" old signed driver desktop-upgrade.py personal_upgrade.py linked.js stand-in.ts | ssh_remote "cd $remote && tar -xf -"
ssh_remote "cd $remote && bash -se -- '$TARGET' '$CURRENT' '$VERSION'" <<'REMOTE'
set -euo pipefail
cd -P .
case "$(uname -sm)" in
  'Darwin arm64') target=macos-arm64 ;;
  'Linux x86_64') target=linux-x64 ;;
  'Linux aarch64') target=linux-arm64 ;;
  *) exit 1 ;;
esac
[[ "$target" == "$1" && "$(id -u)" != 0 ]] || exit 1
runner=(python3 desktop-upgrade.py "$PWD/old" "$PWD/signed" "$2" "$3" "$PWD/driver")
if [[ "$target" == macos-arm64 ]]; then
  "${runner[@]}"
else
  [[ "${XDG_RUNTIME_DIR:?}" == "/run/user/$(id -u)" && -S "$XDG_RUNTIME_DIR/bus" ]] || exit 1
  export DBUS_SESSION_BUS_ADDRESS="unix:path=$XDG_RUNTIME_DIR/bus"
  xvfb-run -a "${runner[@]}" --systemd
fi
bun linked.js "$PWD/old" "$PWD/signed" --transport ssh
REMOTE

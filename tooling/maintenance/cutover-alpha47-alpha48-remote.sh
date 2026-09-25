#!/bin/sh
# Receives exact identities from the paired Mac. The caller already holds
# provision.gate through fd 8 for this entire stop/backup/activation.
set -eu
[ "$#" = 16 ]
root=$1; uid=$2; unit=$3; stage=$4; previous=$5; backup=$6; unit_digest=$7
source_pid=$8; source_runtime=$9
shift 9
source_runtime_bytes=$1; source_bundle=$2; source_bundle_bytes=$3
target_runtime=$4; target_runtime_bytes=$5
target_bundle=$6; target_bundle_bytes=$7
active="$root/active"
state="$root/state/state-document.json"
socket="/tmp/tend-daemon-$uid/tend.sock"

refuse() { printf 'offline cutover refused: %s\n' "$1" >&2; exit 1; }
missing() { [ ! -e "$1" ] && [ ! -L "$1" ]; }
file_digest() { sha256sum "$1" | cut -d ' ' -f 1; }
exact_pair() {
  dir=$1; rd=$2; rb=$3; bd=$4; bb=$5
  [ -d "$dir" ] && [ ! -L "$dir" ] && [ "$(stat -c %u "$dir")" = "$uid" ] &&
    [ "$(stat -c %a "$dir")" = 700 ] || return 1
  [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf x | wc -c)" = 3 ] || return 1
  [ -f "$dir/runtime" ] && [ ! -L "$dir/runtime" ] &&
    [ "$(stat -c %u "$dir/runtime")" = "$uid" ] &&
    [ "$(stat -c %a "$dir/runtime")" = 700 ] &&
    [ "$(stat -c %s "$dir/runtime")" = "$rb" ] &&
    [ "$(file_digest "$dir/runtime")" = "$rd" ] || return 1
  [ -f "$dir/daemon.mjs" ] && [ ! -L "$dir/daemon.mjs" ] &&
    [ "$(stat -c %u "$dir/daemon.mjs")" = "$uid" ] &&
    [ "$(stat -c %a "$dir/daemon.mjs")" = 600 ] &&
    [ "$(stat -c %s "$dir/daemon.mjs")" = "$bb" ] &&
    [ "$(file_digest "$dir/daemon.mjs")" = "$bd" ] || return 1
  [ -f "$dir/manifest" ] && [ ! -L "$dir/manifest" ] &&
    [ "$(stat -c %u "$dir/manifest")" = "$uid" ] &&
    [ "$(stat -c %a "$dir/manifest")" = 600 ] &&
    [ "$(stat -c %h "$dir/manifest")" = 1 ] &&
    [ "$(stat -c %s "$dir/manifest")" = 145 ] || return 1
  [ "$(cat "$dir/manifest")" = "runtime $rd
daemon $bd" ]
}

[ "$root" = "$HOME/.local/share/dev.michiadas.tend" ] || refuse root
[ "$unit" = "$HOME/.config/systemd/user/dev.michiadas.tend.daemon.service" ] || refuse unit
case "$stage" in "$root"/active.incoming-????????????????) ;; *) refuse stage;; esac
case "$previous" in "$root"/active.previous-????????????????) ;; *) refuse previous;; esac
case "$backup" in "$root".alpha47-backup-????????????????) ;; *) refuse backup;; esac
variants=$(find "$root" -mindepth 1 -maxdepth 1 \
  \( -name 'active.incoming-*' -o -name 'active.previous-*' \) -printf '%f\n')
[ "$variants" = "$(basename "$stage")" ] || refuse active-pair-topology
missing "$root/provision.lock" || refuse provision-holder
[ -f "$unit" ] && [ ! -L "$unit" ] &&
  [ "$(stat -c %u "$unit")" = "$uid" ] &&
  [ "$(stat -c %a "$unit")" = 600 ] &&
  [ "$(stat -c %h "$unit")" = 1 ] &&
  [ "$(file_digest "$unit")" = "$unit_digest" ] || refuse unit-identity
missing "$previous" && missing "$backup" || refuse existing-custody
exact_pair "$active" "$source_runtime" "$source_runtime_bytes" "$source_bundle" "$source_bundle_bytes" ||
  refuse source-active
exact_pair "$stage" "$target_runtime" "$target_runtime_bytes" "$target_bundle" "$target_bundle_bytes" ||
  refuse target-stage
standing=$(systemctl --user show dev.michiadas.tend.daemon.service --property=ActiveState,SubState,MainPID)
printf '%s\n' "$standing" | grep -qx 'ActiveState=active' || refuse standing-active
printf '%s\n' "$standing" | grep -qx 'SubState=running' || refuse standing-substate
printf '%s\n' "$standing" | grep -qx "MainPID=$source_pid" || refuse standing-pid
[ -f "$state" ] && [ ! -L "$state" ] &&
  [ "$(stat -c %u "$state")" = "$uid" ] &&
  [ "$(stat -c %a "$state")" = 600 ] &&
  [ "$(stat -c %h "$state")" = 1 ] || refuse state-file
schema=$(python3 -c 'import json,sys; value=json.load(open(sys.argv[1], encoding="utf-8")); print(value.get("schemaVersion") if isinstance(value, dict) else "invalid")' "$state")
[ "$schema" = 2 ] || refuse state-schema

# A failed stop leaves every generation in place. After a proved stop, the
# trap may restart old code only before *any* candidate start attempt and
# only when the durable post-stop state bytes are still unchanged.
stopped=0
start_attempted=0
recover() {
  status=$?
  trap - EXIT
  if [ "$status" -ne 0 ] && [ "$stopped" = 1 ] && [ "$start_attempted" = 0 ] &&
    [ "$(file_digest "$state")" = "$state_digest" ]; then
    if exact_pair "$previous" "$source_runtime" "$source_runtime_bytes" "$source_bundle" "$source_bundle_bytes"; then
      if exact_pair "$active" "$target_runtime" "$target_runtime_bytes" "$target_bundle" "$target_bundle_bytes" &&
        missing "$stage.rejected"; then
        mv -T -- "$active" "$stage.rejected" && sync -f "$root" || true
      fi
      if missing "$active"; then
        mv -T -- "$previous" "$active" && sync -f "$root" || true
      fi
    fi
    if exact_pair "$active" "$source_runtime" "$source_runtime_bytes" "$source_bundle" "$source_bundle_bytes"; then
      systemctl --user start dev.michiadas.tend.daemon.service || true
    fi
  fi
  exit "$status"
}
trap recover EXIT

printf 'cutover: exact source and staged target proved; stopping unit\n' >&2
systemctl --user stop dev.michiadas.tend.daemon.service
properties=$(systemctl --user show dev.michiadas.tend.daemon.service --property=ActiveState,SubState,MainPID)
printf '%s\n' "$properties" | grep -qx 'ActiveState=inactive' || refuse stop-active
printf '%s\n' "$properties" | grep -qx 'SubState=dead' || refuse stop-substate
printf '%s\n' "$properties" | grep -qx 'MainPID=0' || refuse stop-pid
if curl --disable --silent --max-time 1 --unix-socket "$socket" http://localhost/v1/health >/dev/null 2>&1; then
  refuse socket-writer
fi
post_schema=$(python3 -c 'import json,sys; value=json.load(open(sys.argv[1], encoding="utf-8")); print(value.get("schemaVersion") if isinstance(value, dict) else "invalid")' "$state")
[ "$post_schema" = 2 ] || refuse post-stop-schema
state_digest=$(file_digest "$state")
stopped=1
backup_bytes=$(du -sb -- "$root" | cut -f1)
printf 'cutover: unit stopped; copying %s bytes to private sibling backup\n' "$backup_bytes" >&2
umask 077
cp -a -- "$root" "$backup"
[ -d "$backup" ] && [ ! -L "$backup" ] &&
  [ "$(stat -c %u "$backup")" = "$uid" ] &&
  [ "$(stat -c %a "$backup")" = 700 ] &&
  [ "$(file_digest "$backup/state/state-document.json")" = "$state_digest" ] ||
  refuse backup-identity
diff -qr -- "$root" "$backup" >/dev/null || refuse backup-copy
# GNU sync -f uses syncfs(2): Linux flushes the containing filesystem's
# pending file data and metadata, including every copied backup descendant.
sync -f "$backup"
sync -f "$(dirname "$backup")"
printf 'cutover: backup synced: %s; state=%s\n' "$backup" "$state_digest" >&2

exact_pair "$active" "$source_runtime" "$source_runtime_bytes" "$source_bundle" "$source_bundle_bytes" ||
  refuse source-changed
exact_pair "$stage" "$target_runtime" "$target_runtime_bytes" "$target_bundle" "$target_bundle_bytes" ||
  refuse stage-changed
missing "$root/provision.lock" || refuse provision-holder
[ "$(file_digest "$state")" = "$state_digest" ] || refuse state-changed
mv -T -- "$active" "$previous"
sync -f "$root"
exact_pair "$previous" "$source_runtime" "$source_runtime_bytes" "$source_bundle" "$source_bundle_bytes" ||
  refuse previous-changed
mv -T -- "$stage" "$active"
sync -f "$root"
exact_pair "$active" "$target_runtime" "$target_runtime_bytes" "$target_bundle" "$target_bundle_bytes" ||
  refuse candidate-changed
missing "$root/provision.lock" || refuse provision-holder
[ "$(file_digest "$state")" = "$state_digest" ] || refuse state-changed

# Set this before invoking systemd: a lost reply can hide a completed start.
start_attempted=1
printf 'cutover: candidate promoted; attempting alpha.48 start\n' >&2
systemctl --user start dev.michiadas.tend.daemon.service
trap - EXIT
printf 'cutover: candidate start returned; proving build and state on Mac\n' >&2
printf 'started-v1 backup=%s state=%s\n' "$backup" "$state_digest"

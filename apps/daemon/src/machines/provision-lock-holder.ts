/** Byte-stable legacy provision-lock holder shared with sealed cutover. */

/* This script is process identity: changing any byte changes the cmdline
 * recognized by current and legacy provisioners. */
export const HOLD_TRANSACTION_LOCK = `
set -eu
umask 077
root=$1
lock=$2
expected_uid=$3
token=$4
gate=$5
candidate="$root/provision.owner-$token"
closing="$root/provision.closing-$token"
gate_is_exact() {
  [ "$gate" = "$root/provision.gate" ]
  [ -f "$gate" ]
  [ ! -L "$gate" ]
  [ "$(stat -c %u "$gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate")" = 600 ]
  [ "$(stat -c %s "$gate")" = 0 ]
  [ "$(stat -c %h "$gate")" = 1 ]
}
candidate_is_exact() {
  [ -f "$candidate" ]
  [ ! -L "$candidate" ]
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
  [ "$(stat -c %a "$candidate")" = 600 ]
  [ "$(stat -c %s "$candidate")" -le 128 ]
  [ "$(cat "$candidate")" = "$token $$ $expected_uid" ]
}
closing_is_exact() {
  [ -f "$closing" ]
  [ ! -L "$closing" ]
  [ "$(stat -c %u "$closing")" = "$expected_uid" ]
  [ "$(stat -c %a "$closing")" = 600 ]
  [ "$(stat -c %s "$closing")" -le 128 ]
  [ "$(stat -c %h "$closing")" = 1 ]
  [ "$(cat "$closing")" = "$token $$ $expected_uid" ]
}
lock_is_mine() {
  [ -f "$lock" ]
  [ ! -L "$lock" ]
  [ "$(stat -c %u "$lock")" = "$expected_uid" ]
  [ "$(stat -c %a "$lock")" = 600 ]
  [ "$(stat -c %s "$lock")" -le 128 ]
  [ "$candidate" -ef "$lock" ]
}
cleanup_started=0
cleanup() {
  if [ "$cleanup_started" = 1 ]; then return; fi
  cleanup_started=1
  trap '' HUP INT TERM
  candidate_is_exact
  if ! lock_is_mine; then
    rm -f -- "$candidate"
    sync -f "$root" 2>/dev/null || true
    return
  fi
  printf '%s %s %s\n' "$token" "$$" "$expected_uid" > "$closing"
  chmod 600 "$closing"
  sync -f "$closing"
  sync -f "$root"
  closing_is_exact
  flock -x 9
  gate_is_exact
  [ "/proc/$$/fd/9" -ef "$gate" ]
  candidate_is_exact
  closing_is_exact
  lock_is_mine
  rm -f -- "$lock" "$candidate" "$closing"
  sync -f "$root" 2>/dev/null || true
}
gate_is_exact
exec 9<"$gate"
[ "/proc/$$/fd/9" -ef "$gate" ]
trap 'exit 0' HUP INT TERM
trap cleanup EXIT
set -C
printf '%s %s %s\n' "$token" "$$" "$expected_uid" > "$candidate"
chmod 600 "$candidate"
[ "$(stat -c %u "$candidate")" = "$expected_uid" ]
sync -f "$candidate"
if ! ln "$candidate" "$lock" 2>/dev/null; then exit 75; fi
sync -f "$root"
IFS= read -r _ || true
`

/** Byte-exact compatibility contracts for remote provision gates. */

export const PROVISION_GATE_SEAL_V1 =
  "tend-provision-gate-sealed-v1\n"

export const PROVISION_LOCK_SEAL_V1 =
  "tend-provision-lock-sealed-v1\n"

/** Expects `root`, `gate`, and `expected_uid` in the calling shell. */
export const ASSERT_EXACT_EMPTY_PROVISION_GATE = `[ "$gate" = "$root/provision.gate" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]`

const RETIRED_LEGACY_FENCE_ASSERTIONS = `
gate_seal_is_exact() {
  [ -f "$gate" ]
  [ ! -L "$gate" ]
  [ "$(stat -c %u "$gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate")" = 600 ]
  [ "$(stat -c %s "$gate")" = 30 ]
  [ "$(stat -c %h "$gate")" = 1 ]
  printf 'tend-provision-gate-sealed-v1\n' | cmp -s - "$gate"
}
lock_seal_is_exact() {
  [ -f "$lock" ]
  [ ! -L "$lock" ]
  [ "$(stat -c %u "$lock")" = "$expected_uid" ]
  [ "$(stat -c %a "$lock")" = 600 ]
  [ "$(stat -c %s "$lock")" = 30 ]
  [ "$(stat -c %h "$lock")" = 1 ]
  printf 'tend-provision-lock-sealed-v1\n' | cmp -s - "$lock"
}
anchor_is_exact() {
  [ -f "$anchor" ]
  [ ! -L "$anchor" ]
  [ "$(stat -c %u "$anchor")" = "$expected_uid" ]
  [ "$(stat -c %a "$anchor")" = 600 ]
  [ "$(stat -c %s "$anchor")" = 0 ]
}`

/** Recreate the runtime-only retired pair after durable authority is proved. */
export const RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE = `
set -eu
set -f
umask 077
root=$1
lock=$2
gate=$3
expected_uid=$4
lock_incoming="$root/provision.lock.sealed-v1.reconstructing"
gate_incoming="$root/provision.gate.sealed-v1.reconstructing"
[ "$lock" = "$root/provision.lock" ]
[ "$gate" = "$root/provision.gate" ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]

lock_path_is_exact() {
  path=$1
  [ -f "$path" ]
  [ ! -L "$path" ]
  [ "$(stat -c %u "$path")" = "$expected_uid" ]
  [ "$(stat -c %a "$path")" = 600 ]
  [ "$(stat -c %s "$path")" = 30 ]
  links=$(stat -c %h "$path")
  [ "$links" = 1 ] || [ "$links" = 2 ]
  printf 'tend-provision-lock-sealed-v1\n' | cmp -s - "$path"
}
gate_path_is_exact() {
  path=$1
  [ -f "$path" ]
  [ ! -L "$path" ]
  [ "$(stat -c %u "$path")" = "$expected_uid" ]
  [ "$(stat -c %a "$path")" = 600 ]
  [ "$(stat -c %s "$path")" = 30 ]
  links=$(stat -c %h "$path")
  [ "$links" = 1 ] || [ "$links" = 2 ]
  printf 'tend-provision-gate-sealed-v1\n' | cmp -s - "$path"
}
normalize_lock() {
  if [ ! -e "$lock" ] && [ ! -L "$lock" ]; then
    if [ ! -e "$lock_incoming" ] && [ ! -L "$lock_incoming" ]; then
      (set -C; printf 'tend-provision-lock-sealed-v1\n' > "$lock_incoming") 2>/dev/null
      chmod 600 "$lock_incoming"
      lock_path_is_exact "$lock_incoming"
      [ "$(stat -c %h "$lock_incoming")" = 1 ]
      sync -f "$lock_incoming"
    else
      lock_path_is_exact "$lock_incoming"
      [ "$(stat -c %h "$lock_incoming")" = 1 ]
    fi
    ln -- "$lock_incoming" "$lock" 2>/dev/null || true
    sync -f "$root"
  fi
  lock_path_is_exact "$lock"
  if [ -e "$lock_incoming" ] || [ -L "$lock_incoming" ]; then
    lock_path_is_exact "$lock_incoming"
    if [ "$lock_incoming" -ef "$lock" ]; then
      [ "$(stat -c %h "$lock")" = 2 ]
    else
      [ "$(stat -c %h "$lock")" = 1 ]
      [ "$(stat -c %h "$lock_incoming")" = 1 ]
    fi
    rm -- "$lock_incoming"
    sync -f "$root"
  fi
  lock_path_is_exact "$lock"
  [ "$(stat -c %h "$lock")" = 1 ]
}
normalize_gate() {
  if [ ! -e "$gate" ] && [ ! -L "$gate" ]; then
    if [ ! -e "$gate_incoming" ] && [ ! -L "$gate_incoming" ]; then
      (set -C; printf 'tend-provision-gate-sealed-v1\n' > "$gate_incoming") 2>/dev/null
      chmod 600 "$gate_incoming"
      gate_path_is_exact "$gate_incoming"
      [ "$(stat -c %h "$gate_incoming")" = 1 ]
      sync -f "$gate_incoming"
    else
      gate_path_is_exact "$gate_incoming"
      [ "$(stat -c %h "$gate_incoming")" = 1 ]
    fi
    ln -- "$gate_incoming" "$gate" 2>/dev/null || true
    sync -f "$root"
  fi
  gate_path_is_exact "$gate"
  if [ -e "$gate_incoming" ] || [ -L "$gate_incoming" ]; then
    gate_path_is_exact "$gate_incoming"
    if [ "$gate_incoming" -ef "$gate" ]; then
      [ "$(stat -c %h "$gate")" = 2 ]
    else
      [ "$(stat -c %h "$gate")" = 1 ]
      [ "$(stat -c %h "$gate_incoming")" = 1 ]
    fi
    rm -- "$gate_incoming"
    sync -f "$root"
  fi
  gate_path_is_exact "$gate"
  [ "$(stat -c %h "$gate")" = 1 ]
}

if [ -e "$gate_incoming" ] || [ -L "$gate_incoming" ]; then
  gate_path_is_exact "$gate_incoming"
  if [ ! -e "$lock" ] && [ ! -L "$lock" ]; then exit 1; fi
  lock_path_is_exact "$lock"
  [ "$(stat -c %h "$lock")" = 1 ]
  [ ! -e "$lock_incoming" ]
  [ ! -L "$lock_incoming" ]
fi
if [ -e "$gate" ] || [ -L "$gate" ]; then
  gate_path_is_exact "$gate"
  if [ ! -e "$lock" ] && [ ! -L "$lock" ]; then exit 1; fi
fi
normalize_lock
normalize_gate
sync -f "$root"
printf 'reconstructed-v1\n'
`

/**
 * Publishes the retired legacy fence beneath inherited exclusive descriptor 9
 * and persistent descriptor 8. Crash-visible transitional topology is left
 * intact for the separate recovery protocol; foreign paths are never removed.
 */
export const SEAL_LEGACY_PROVISION_GATE = `
set -eu
set -f
umask 077
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
holder=$6
proc_root=$7
persistent_gate=$8
candidate="$root/provision.owner-$token"
anchor="$root/provision.gate.unsealed-$token"
gate_incoming="$root/provision.gate.sealed-v1.incoming-$token"
lock_incoming="$root/provision.lock.sealed-v1.incoming-$token"
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
[ "$proc_root" = /proc ]
case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#token}" = 32 ]
persistent_root=$(dirname "$persistent_gate")
[ "$persistent_gate" = "$persistent_root/provision.gate" ]
[ "$persistent_root" != "$root" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ -f "$persistent_gate" ]
[ ! -L "$persistent_gate" ]
[ "/proc/$$/fd/9" -ef "$gate" ]
[ "/proc/$$/fd/8" -ef "$persistent_gate" ]
if [ "$gate" -ef "$persistent_gate" ]; then exit 1; fi
if [ "/proc/$$/fd/9" -ef "/proc/$$/fd/8" ]; then exit 1; fi
flock -x 9
flock -x 8
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]

empty_gate_is_exact() {
  [ -f "$gate" ]
  [ ! -L "$gate" ]
  [ "$(stat -c %u "$gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate")" = 600 ]
  [ "$(stat -c %s "$gate")" = 0 ]
  [ "$(stat -c %h "$gate")" = 1 ]
}
persistent_gate_is_exact() {
  [ "$persistent_gate" = "$persistent_root/provision.gate" ]
  [ "$persistent_root" != "$root" ]
  [ -d "$persistent_root" ]
  [ ! -L "$persistent_root" ]
  [ "$(stat -c %u "$persistent_root")" = "$expected_uid" ]
  [ "$(stat -c %a "$persistent_root")" = 700 ]
  [ -f "$persistent_gate" ]
  [ ! -L "$persistent_gate" ]
  [ "$(stat -c %u "$persistent_gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$persistent_gate")" = 600 ]
  [ "$(stat -c %s "$persistent_gate")" = 0 ]
  [ "$(stat -c %h "$persistent_gate")" = 1 ]
  [ "/proc/$$/fd/8" -ef "$persistent_gate" ]
  if [ "$persistent_gate" -ef "$gate" ]; then return 1; fi
  if [ "/proc/$$/fd/8" -ef "/proc/$$/fd/9" ]; then return 1; fi
}
candidate_is_exact() {
  [ -f "$candidate" ]
  [ ! -L "$candidate" ]
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
  [ "$(stat -c %a "$candidate")" = 600 ]
  [ "$(stat -c %s "$candidate")" -le 128 ]
  [ "$(cat "$candidate")" = "$token $holder_pid $expected_uid" ]
}
holder_lock_is_exact() {
  [ -f "$lock" ]
  [ ! -L "$lock" ]
  [ "$(stat -c %u "$lock")" = "$expected_uid" ]
  [ "$(stat -c %a "$lock")" = 600 ]
  [ "$(stat -c %s "$lock")" -le 128 ]
  line=$(cat "$lock")
  set -- $line
  [ "$#" = 3 ]
  [ "$1" = "$token" ]
  printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{0,9}$'
  [ "$3" = "$expected_uid" ]
  holder_pid=$2
  candidate_is_exact
  [ "$candidate" -ef "$lock" ]
}
holder_is_exact() {
  [ -r "$proc_root/$holder_pid/status" ]
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$holder_pid/status")" = "$expected_uid" ]
  printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "$proc_root/$holder_pid/cmdline"
}
${RETIRED_LEGACY_FENCE_ASSERTIONS}
incoming_gate_is_exact() {
  [ -f "$gate_incoming" ]
  [ ! -L "$gate_incoming" ]
  [ "$(stat -c %u "$gate_incoming")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate_incoming")" = 600 ]
  [ "$(stat -c %s "$gate_incoming")" = 30 ]
  [ "$(stat -c %h "$gate_incoming")" = 1 ]
  printf 'tend-provision-gate-sealed-v1\n' | cmp -s - "$gate_incoming"
}
incoming_lock_is_exact() {
  [ -f "$lock_incoming" ]
  [ ! -L "$lock_incoming" ]
  [ "$(stat -c %u "$lock_incoming")" = "$expected_uid" ]
  [ "$(stat -c %a "$lock_incoming")" = 600 ]
  [ "$(stat -c %s "$lock_incoming")" = 30 ]
  [ "$(stat -c %h "$lock_incoming")" = 1 ]
  printf 'tend-provision-lock-sealed-v1\n' | cmp -s - "$lock_incoming"
}

empty_gate_is_exact
persistent_gate_is_exact
[ "/proc/$$/fd/9" -ef "$gate" ]
holder_lock_is_exact
holder_is_exact
[ ! -e "$anchor" ]
[ ! -L "$anchor" ]
[ ! -e "$gate_incoming" ]
[ ! -L "$gate_incoming" ]
[ ! -e "$lock_incoming" ]
[ ! -L "$lock_incoming" ]
(set -C; printf 'tend-provision-gate-sealed-v1\n' > "$gate_incoming") 2>/dev/null
chmod 600 "$gate_incoming"
(set -C; printf 'tend-provision-lock-sealed-v1\n' > "$lock_incoming") 2>/dev/null
chmod 600 "$lock_incoming"
incoming_gate_is_exact
incoming_lock_is_exact
sync -f "$gate_incoming"
sync -f "$lock_incoming"

empty_gate_is_exact
persistent_gate_is_exact
[ "/proc/$$/fd/9" -ef "$gate" ]
holder_lock_is_exact
holder_is_exact
ln -- "$gate" "$anchor"
anchor_is_exact
[ "$anchor" -ef "$gate" ]
[ "$(stat -c %h "$gate")" = 2 ]
[ "/proc/$$/fd/9" -ef "$anchor" ]
sync -f "$root"

incoming_gate_is_exact
incoming_lock_is_exact
persistent_gate_is_exact
holder_lock_is_exact
holder_is_exact
mv -T -- "$lock_incoming" "$lock"
lock_seal_is_exact
candidate_is_exact
holder_is_exact
[ "/proc/$$/fd/9" -ef "$anchor" ]
sync -f "$root"

incoming_gate_is_exact
persistent_gate_is_exact
lock_seal_is_exact
candidate_is_exact
holder_is_exact
mv -T -- "$gate_incoming" "$gate"
gate_seal_is_exact
lock_seal_is_exact
anchor_is_exact
[ "$(stat -c %h "$anchor")" = 1 ]
[ "/proc/$$/fd/9" -ef "$anchor" ]
if [ "/proc/$$/fd/9" -ef "$gate" ]; then exit 1; fi
persistent_gate_is_exact
candidate_is_exact
holder_is_exact
sync -f "$root"
printf 'sealed-v1\n'
`

/** Remove only the drained old-gate anchor after the unchanged holder exits. */
export const CLEAN_RETIRED_LEGACY_PROVISION_FENCE = `
set -eu
set -f
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
holder=$6
proc_root=$7
candidate="$root/provision.owner-$token"
closing="$root/provision.closing-$token"
anchor="$root/provision.gate.unsealed-$token"
gate_incoming="$root/provision.gate.sealed-v1.incoming-$token"
lock_incoming="$root/provision.lock.sealed-v1.incoming-$token"
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
[ "$proc_root" = /proc ]
case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#token}" = 32 ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
${RETIRED_LEGACY_FENCE_ASSERTIONS}
gate_seal_is_exact
lock_seal_is_exact
anchor_is_exact
[ "$(stat -c %h "$anchor")" = 1 ]
if [ "$gate" -ef "$anchor" ]; then exit 1; fi
exec 9<"$gate"
exec 8<"$anchor"
[ "/proc/$$/fd/9" -ef "$gate" ]
[ "/proc/$$/fd/8" -ef "$anchor" ]
if [ "/proc/$$/fd/9" -ef "/proc/$$/fd/8" ]; then exit 1; fi
flock -x 9
flock -x 8
gate_seal_is_exact
lock_seal_is_exact
anchor_is_exact
[ "$(stat -c %h "$anchor")" = 1 ]
[ "/proc/$$/fd/9" -ef "$gate" ]
[ "/proc/$$/fd/8" -ef "$anchor" ]
set +f
set -- "$proc_root"/[1-9]*/status
set -f
for status do
  pid=\${status#"$proc_root"/}
  pid=\${pid%/status}
  cmdline="$proc_root/$pid/cmdline"
  [ -r "$status" ] || continue
  [ -r "$cmdline" ] || continue
  [ "$(awk '/^Uid:/{print $2}' "$status")" = "$expected_uid" ] || continue
  if printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "$cmdline"; then
    exit 1
  fi
done
for residue in "$candidate" "$closing" "$gate_incoming" "$lock_incoming"; do
  [ ! -e "$residue" ]
  [ ! -L "$residue" ]
done
gate_seal_is_exact
lock_seal_is_exact
anchor_is_exact
[ "$(stat -c %h "$anchor")" = 1 ]
[ "/proc/$$/fd/9" -ef "$gate" ]
[ "/proc/$$/fd/8" -ef "$anchor" ]
rm -- "$anchor"
sync -f "$root"
gate_seal_is_exact
lock_seal_is_exact
[ ! -e "$anchor" ]
[ ! -L "$anchor" ]
printf 'clean-v1\n'
`


import type { ProvisionLockIdentity } from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"

export const PROVISION_GATE_SEAL_V1 =
  "tend-provision-gate-sealed-v1\n"

export const PROVISION_LOCK_SEAL_V1 =
  "tend-provision-lock-sealed-v1\n"

export const ASSERT_EXACT_EMPTY_PROVISION_GATE = `[ "$gate" = "$root/provision.gate" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]`

export const RETIRED_LEGACY_FENCE_ASSERTIONS = `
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

const PERSISTENT_PROVISION_GATE_ASSERTIONS = `
persistent_gate_is_exact() {
  [ "$persistent_gate" = "$persistent_root/provision.gate" ] || return 1
  [ "$persistent_root" != "$root" ] || return 1
  [ -d "$persistent_root" ] || return 1
  [ ! -L "$persistent_root" ] || return 1
  [ "$(stat -c %u "$persistent_root")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$persistent_root")" = 700 ] || return 1
  [ -f "$persistent_gate" ] || return 1
  [ ! -L "$persistent_gate" ] || return 1
  [ "$(stat -c %u "$persistent_gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$persistent_gate")" = 600 ] || return 1
  [ "$(stat -c %s "$persistent_gate")" = 0 ] || return 1
  [ "$(stat -c %h "$persistent_gate")" = 1 ] || return 1
  [ "/proc/$$/fd/8" -ef "$persistent_gate" ] || return 1
  if [ "$persistent_gate" -ef "$gate" ]; then return 1; fi
  if [ "/proc/$$/fd/8" -ef "/proc/$$/fd/9" ]; then return 1; fi
}`

export const OBSERVE_LEGACY_PROVISION_FENCE = `
set -eu
set -f
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
candidate="$root/provision.owner-$token"
closing="$root/provision.closing-$token"
anchor="$root/provision.gate.unsealed-$token"
gate_incoming="$root/provision.gate.sealed-v1.incoming-$token"
lock_incoming="$root/provision.lock.sealed-v1.incoming-$token"
reconstructing_gate="$root/provision.gate.sealed-v1.reconstructing"
reconstructing_lock="$root/provision.lock.sealed-v1.reconstructing"
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#token}" = 32 ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]

missing() {
  [ ! -e "$1" ] && [ ! -L "$1" ]
}
missing "$reconstructing_gate"
missing "$reconstructing_lock"
empty_gate_is_exact() {
  expected_links=$1
  [ -f "$gate" ] || return 1
  [ ! -L "$gate" ] || return 1
  [ "$(stat -c %u "$gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate")" = 600 ] || return 1
  [ "$(stat -c %s "$gate")" = 0 ] || return 1
  [ "$(stat -c %h "$gate")" = "$expected_links" ] || return 1
}
gate_seal_is_exact() {
  [ -f "$gate" ] || return 1
  [ ! -L "$gate" ] || return 1
  [ "$(stat -c %u "$gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate")" = 600 ] || return 1
  [ "$(stat -c %s "$gate")" = 30 ] || return 1
  [ "$(stat -c %h "$gate")" = 1 ] || return 1
  printf 'tend-provision-gate-sealed-v1\n' | cmp -s - "$gate" || return 1
}
lock_seal_is_exact() {
  [ -f "$lock" ] || return 1
  [ ! -L "$lock" ] || return 1
  [ "$(stat -c %u "$lock")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$lock")" = 600 ] || return 1
  [ "$(stat -c %s "$lock")" = 30 ] || return 1
  [ "$(stat -c %h "$lock")" = 1 ] || return 1
  printf 'tend-provision-lock-sealed-v1\n' | cmp -s - "$lock" || return 1
}
incoming_gate_is_exact() {
  [ -f "$gate_incoming" ] || return 1
  [ ! -L "$gate_incoming" ] || return 1
  [ "$(stat -c %u "$gate_incoming")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate_incoming")" = 600 ] || return 1
  [ "$(stat -c %s "$gate_incoming")" = 30 ] || return 1
  [ "$(stat -c %h "$gate_incoming")" = 1 ] || return 1
  printf 'tend-provision-gate-sealed-v1\n' | cmp -s - "$gate_incoming" || return 1
}
incoming_lock_is_exact() {
  [ -f "$lock_incoming" ] || return 1
  [ ! -L "$lock_incoming" ] || return 1
  [ "$(stat -c %u "$lock_incoming")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$lock_incoming")" = 600 ] || return 1
  [ "$(stat -c %s "$lock_incoming")" = 30 ] || return 1
  [ "$(stat -c %h "$lock_incoming")" = 1 ] || return 1
  printf 'tend-provision-lock-sealed-v1\n' | cmp -s - "$lock_incoming" || return 1
}
candidate_is_exact() {
  [ -f "$candidate" ] || return 1
  [ ! -L "$candidate" ] || return 1
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$candidate")" = 600 ] || return 1
  [ "$(stat -c %s "$candidate")" -le 128 ] || return 1
  line=$(cat "$candidate") || return 1
  set -- $line
  [ "$#" = 3 ] || return 1
  [ "$1" = "$token" ] || return 1
  printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{0,9}$' || return 1
  [ "$3" = "$expected_uid" ] || return 1
  holder_pid=$2
  [ "$line" = "$token $holder_pid $expected_uid" ] || return 1
}
closing_is_exact() {
  [ -f "$closing" ] || return 1
  [ ! -L "$closing" ] || return 1
  [ "$(stat -c %u "$closing")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$closing")" = 600 ] || return 1
  [ "$(stat -c %s "$closing")" -le 128 ] || return 1
  [ "$(stat -c %h "$closing")" = 1 ] || return 1
  [ "$(cat "$closing")" = "$token $holder_pid $expected_uid" ] || return 1
}
holder_lock_is_exact() {
  candidate_is_exact || return 1
  [ -f "$lock" ] || return 1
  [ ! -L "$lock" ] || return 1
  [ "$(stat -c %u "$lock")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$lock")" = 600 ] || return 1
  [ "$(stat -c %s "$lock")" -le 128 ] || return 1
  [ "$candidate" -ef "$lock" ] || return 1
  [ "$(stat -c %h "$candidate")" = 2 ] || return 1
  if ! missing "$closing"; then closing_is_exact || return 1; fi
}
anchor_is_linked_gate() {
  [ -f "$anchor" ] || return 1
  [ ! -L "$anchor" ] || return 1
  [ "$(stat -c %u "$anchor")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$anchor")" = 600 ] || return 1
  [ "$(stat -c %s "$anchor")" = 0 ] || return 1
  [ "$(stat -c %h "$anchor")" = 2 ] || return 1
  [ "$anchor" -ef "$gate" ] || return 1
}
anchor_is_retired() {
  [ -f "$anchor" ] || return 1
  [ ! -L "$anchor" ] || return 1
  [ "$(stat -c %u "$anchor")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$anchor")" = 600 ] || return 1
  [ "$(stat -c %s "$anchor")" = 0 ] || return 1
  [ "$(stat -c %h "$anchor")" = 1 ] || return 1
  if [ -e "$gate" ] && [ "$anchor" -ef "$gate" ]; then return 1; fi
}
residue_is_exact_or_missing() {
  if ! missing "$candidate"; then
    candidate_is_exact || return 1
    [ "$(stat -c %h "$candidate")" = 1 ] || return 1
    if ! missing "$closing"; then closing_is_exact || return 1; fi
  else
    missing "$closing" || return 1
  fi
}

# Another token's cutover residue makes this observation ambiguous.
reserved_marks=$(find "$root" -mindepth 1 -maxdepth 1 '(' -name 'provision.owner-*' -o -name 'provision.closing-*' -o -name 'provision.gate.unsealed-*' -o -name 'provision.gate.sealed-v1.incoming-*' -o -name 'provision.lock.sealed-v1.incoming-*' ')' -printf x) || exit 1
reserved_count=\${#reserved_marks}
expected_count=0
for path in "$candidate" "$closing" "$anchor" "$gate_incoming" "$lock_incoming"; do
  if ! missing "$path"; then expected_count=$((expected_count + 1)); fi
done
[ "$reserved_count" -eq "$expected_count" ]

if missing "$gate"; then
  missing "$lock"
  [ "$expected_count" -eq 0 ]
  printf 'missing-v1\n'
  exit 0
fi

if gate_seal_is_exact 2>/dev/null; then
  lock_seal_is_exact
  missing "$gate_incoming"
  missing "$lock_incoming"
  if ! missing "$anchor"; then
    anchor_is_retired
    residue_is_exact_or_missing
  else
    missing "$candidate"
    missing "$closing"
  fi
  printf 'sealed-v1\n'
  exit 0
fi

if empty_gate_is_exact 1 2>/dev/null; then
  missing "$anchor"
  if missing "$gate_incoming"; then
    missing "$lock_incoming"
    if missing "$lock"; then
      missing "$candidate"
      missing "$closing"
    else
      holder_lock_is_exact
    fi
    printf 'legacy-v1\n'
    exit 0
  fi
  incoming_gate_is_exact
  if ! missing "$lock_incoming"; then incoming_lock_is_exact; fi
  if missing "$lock"; then
    missing "$candidate"
    missing "$closing"
  else
    holder_lock_is_exact
  fi
  printf 'prepared-v1\n'
  exit 0
fi

empty_gate_is_exact 2
anchor_is_linked_gate
incoming_gate_is_exact
if lock_seal_is_exact 2>/dev/null; then
  missing "$lock_incoming"
  residue_is_exact_or_missing
  printf 'lock-sealed-v1\n'
  exit 0
fi
incoming_lock_is_exact
holder_lock_is_exact
printf 'anchored-v1\n'
`

const shellSingleQuoted = (value: string): string =>
  `'${value.replaceAll("'", `'\\''`)}'`

export const FORWARD_COMPLETE_LEGACY_PROVISION_FENCE = `
set -eu
set -f
[ "$#" = 6 ]
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
persistent_gate=$6
anchor="$root/provision.gate.unsealed-$token"
gate_incoming="$root/provision.gate.sealed-v1.incoming-$token"
lock_incoming="$root/provision.lock.sealed-v1.incoming-$token"
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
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
${PERSISTENT_PROVISION_GATE_ASSERTIONS}
persistent_gate_is_exact
observe() {
  /bin/sh -c ${shellSingleQuoted(OBSERVE_LEGACY_PROVISION_FENCE)} \
    tend-observe-lock-sealed-fence \
    "$root" "$lock" "$gate" "$expected_uid" "$token"
}
state=$(observe)
case "$state" in
  anchored-v1)
    [ "/proc/$$/fd/9" -ef "$gate" ]
    mv -T -- "$lock_incoming" "$lock"
    sync -f "$root"
    [ "$(observe)" = lock-sealed-v1 ] ;;
  lock-sealed-v1) ;;
  *) exit 1 ;;
esac
[ "/proc/$$/fd/9" -ef "$gate" ]
mv -T -- "$gate_incoming" "$gate"
sync -f "$root"
[ "/proc/$$/fd/9" -ef "$anchor" ]
if [ "/proc/$$/fd/9" -ef "$gate" ]; then exit 1; fi
persistent_gate_is_exact
[ "$(observe)" = sealed-v1 ]
printf 'sealed-v1\n'
`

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
${PERSISTENT_PROVISION_GATE_ASSERTIONS}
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
# Any other token's seal or cleanup residue would leave this seal unobservable
# to the cutover that follows it, so it is recovered or refused first.
[ ! -e "$root/provision.gate.sealed-v1.reconstructing" ]
[ ! -L "$root/provision.gate.sealed-v1.reconstructing" ]
[ ! -e "$root/provision.lock.sealed-v1.reconstructing" ]
[ ! -L "$root/provision.lock.sealed-v1.reconstructing" ]
reserved_marks=$(find "$root" -mindepth 1 -maxdepth 1 '(' -name 'provision.owner-*' -o -name 'provision.closing-*' -o -name 'provision.gate.unsealed-*' -o -name 'provision.gate.sealed-v1.*' -o -name 'provision.lock.sealed-v1.*' ')' -printf x)
[ "\${#reserved_marks}" = 1 ]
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

export const CLEAN_RETIRED_LEGACY_PROVISION_FENCE = `
set -eu
set -f
[ "$#" = 6 ]
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
proc_root=$6
holder=${shellSingleQuoted(HOLD_TRANSACTION_LOCK)}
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
observe() {
  /bin/sh -c ${shellSingleQuoted(OBSERVE_LEGACY_PROVISION_FENCE)} \
    tend-observe-clean-retired-fence \
    "$root" "$lock" "$gate" "$expected_uid" "$token"
}
[ "$(observe)" = sealed-v1 ]
${RETIRED_LEGACY_FENCE_ASSERTIONS}
gate_seal_is_exact
lock_seal_is_exact
if [ ! -e "$anchor" ] && [ ! -L "$anchor" ]; then
  [ ! -e "$candidate" ]
  [ ! -L "$candidate" ]
  [ ! -e "$closing" ]
  [ ! -L "$closing" ]
  [ ! -e "$gate_incoming" ]
  [ ! -L "$gate_incoming" ]
  [ ! -e "$lock_incoming" ]
  [ ! -L "$lock_incoming" ]
  sync -f "$root"
  [ "$(observe)" = sealed-v1 ]
  printf 'clean-v1\n'
  exit 0
fi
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
# Only a process whose argv carries the holder's own name can be the
# holder, so one grep lists those and the exact check below forks per
# candidate, not per process on the machine. A file that vanishes or is
# unreadable is not listed, as the exact check would skip it.
set +f
set -- "$proc_root"/[1-9]*/cmdline
candidates=$(grep -l -s -F -e tend-lock-holder -- "$@" || :)
set -- $candidates
set -f
for cmdline do
  pid=\${cmdline#"$proc_root"/}
  pid=\${pid%/cmdline}
  status="$proc_root/$pid/status"
  [ -r "$status" ] || continue
  [ -r "$cmdline" ] || continue
  # A process may exit between the listing and this read; its vanished
  # status is simply not a holder, and is not a diagnostic.
  [ "$(awk '/^Uid:/{print $2}' "$status" 2>/dev/null)" = "$expected_uid" ] || continue
  if printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "$cmdline"; then
    exit 1
  fi
done
[ "$(observe)" = sealed-v1 ]
if [ -e "$closing" ] || [ -L "$closing" ]; then
  [ "$(observe)" = sealed-v1 ]
  rm -- "$closing"
  sync -f "$root"
  [ "$(observe)" = sealed-v1 ]
fi
if [ -e "$candidate" ] || [ -L "$candidate" ]; then
  [ "$(observe)" = sealed-v1 ]
  rm -- "$candidate"
  sync -f "$root"
  [ "$(observe)" = sealed-v1 ]
fi
[ ! -e "$gate_incoming" ]
[ ! -L "$gate_incoming" ]
[ ! -e "$lock_incoming" ]
[ ! -L "$lock_incoming" ]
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
[ "$(observe)" = sealed-v1 ]
printf 'clean-v1\n'
`

const RESERVED_LEGACY_FENCE_NAMES = `'(' -name 'provision.owner-*' -o -name 'provision.closing-*' -o -name 'provision.gate.unsealed-*' -o -name 'provision.gate.sealed-v1.*' -o -name 'provision.lock.sealed-v1.*' ')'`

export const SURVEY_LEGACY_FENCE_RESIDUE = `
set -eu
set -f
[ "$#" = 2 ]
root=$1
expected_uid=$2
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
names=$(find "$root" -mindepth 1 -maxdepth 1 ${RESERVED_LEGACY_FENCE_NAMES} -printf '%f\\n')
printf 'legacy-fence-residue-v1\\n'
if [ -n "$names" ]; then printf '%s\\n' "$names" | LC_ALL=C sort; fi
`

/** Recovers seal and cleanup residue whose every process is provably gone:
 * no process of this account names its token. Under the exclusive legacy gate
 * it abandons such tokens' pre-anchor temporaries and orphan holder files,
 * then completes at most one anchored token forward and cleans it through the
 * module-owned cleanup. A live token, a stale lock, or anything ambiguous is
 * left as it stands. */
export const RECOVER_ABANDONED_LEGACY_FENCE_RESIDUE = `
set -eu
set -f
umask 077
[ "$#" = 6 ]
root=$1
lock=$2
gate=$3
expected_uid=$4
proc_root=$5
persistent_gate=$6
[ "$gate" = "$root/provision.gate" ]
[ "$lock" = "$root/provision.lock" ]
[ "$proc_root" = /proc ]
case "$expected_uid" in (*[!0-9]*|'') exit 1;; esac
persistent_root=$(dirname "$persistent_gate")
[ "$persistent_gate" = "$persistent_root/provision.gate" ]
[ "$persistent_root" != "$root" ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
missing() {
  [ ! -e "$1" ] && [ ! -L "$1" ]
}
missing "$root/provision.gate.sealed-v1.reconstructing"
missing "$root/provision.lock.sealed-v1.reconstructing"
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
exec 9<"$gate"
[ "/proc/$$/fd/9" -ef "$gate" ]
flock -x 9
[ "/proc/$$/fd/9" -ef "$gate" ]

residue_tokens() {
  names=$(find "$root" -mindepth 1 -maxdepth 1 ${RESERVED_LEGACY_FENCE_NAMES} -printf '%f\\n') || return 1
  names=$(printf '%s\\n' "$names" | LC_ALL=C sort) || return 1
  listed=
  for name in $names; do
    case "$name" in
      (provision.owner-*) found=\${name#provision.owner-} ;;
      (provision.closing-*) found=\${name#provision.closing-} ;;
      (provision.gate.unsealed-*) found=\${name#provision.gate.unsealed-} ;;
      (provision.gate.sealed-v1.incoming-*) found=\${name#provision.gate.sealed-v1.incoming-} ;;
      (provision.lock.sealed-v1.incoming-*) found=\${name#provision.lock.sealed-v1.incoming-} ;;
      (*) return 1 ;;
    esac
    case "$found" in (*[!0-9a-f]*|'') return 1;; esac
    [ "\${#found}" = 32 ] || return 1
    case " $listed " in (*" $found "*) ;; (*) listed="$listed $found" ;; esac
  done
  printf '%s\\n' "$listed"
}
token_is_abandoned() {
  wanted=$1
  set +f
  set -- "$proc_root"/[1-9]*/cmdline
  set -f
  mentions=$(printf '%s\\n' "$wanted" | grep -l -s -F -f - -- "$@" || :)
  for cmdline in $mentions; do
    pid=\${cmdline#"$proc_root"/}
    pid=\${pid%/cmdline}
    status="$proc_root/$pid/status"
    [ -r "$status" ] || continue
    [ "$(awk '/^Uid:/{print $2}' "$status" 2>/dev/null)" = "$expected_uid" ] || continue
    return 1
  done
}
private_single_file() {
  [ -f "$1" ] || return 1
  [ ! -L "$1" ] || return 1
  [ "$(stat -c %u "$1")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$1")" = 600 ] || return 1
  [ "$(stat -c %h "$1")" = 1 ] || return 1
}
abandon_incoming() {
  if missing "$1"; then return 0; fi
  private_single_file "$1" || return 1
  [ "$(stat -c %s "$1")" = 30 ] || return 1
  printf '%s\\n' "$2" | cmp -s - "$1" || return 1
  rm -- "$1" || return 1
}
abandon_holder_file() {
  if missing "$1"; then return 0; fi
  private_single_file "$1" || return 1
  [ "$(stat -c %s "$1")" -le 128 ] || return 1
  line=$(cat "$1") || return 1
  printf '%s\\n' "$line" | grep -Eq "^$2 [1-9][0-9]{0,9} $expected_uid$" || return 1
  rm -- "$1" || return 1
}

tokens=$(residue_tokens)
anchored=
for token in $tokens; do
  if ! missing "$root/provision.gate.unsealed-$token"; then
    [ -z "$anchored" ]
    anchored=$token
    continue
  fi
  if ! token_is_abandoned "$token"; then
    missing "$root/provision.gate.sealed-v1.incoming-$token"
    missing "$root/provision.lock.sealed-v1.incoming-$token"
    continue
  fi
  abandon_incoming "$root/provision.gate.sealed-v1.incoming-$token" tend-provision-gate-sealed-v1
  abandon_incoming "$root/provision.lock.sealed-v1.incoming-$token" tend-provision-lock-sealed-v1
  owner="$root/provision.owner-$token"
  if ! missing "$owner" && [ "$owner" -ef "$lock" ]; then continue; fi
  abandon_holder_file "$owner" "$token"
  abandon_holder_file "$root/provision.closing-$token" "$token"
done
sync -f "$root"

if [ -n "$anchored" ]; then
  token_is_abandoned "$anchored"
  state=$(/bin/sh -c ${shellSingleQuoted(OBSERVE_LEGACY_PROVISION_FENCE)} \\
    tend-observe-abandoned-fence "$root" "$lock" "$gate" "$expected_uid" "$anchored")
  case "$state" in
    (anchored-v1|lock-sealed-v1)
      [ -f "$persistent_gate" ]
      [ ! -L "$persistent_gate" ]
      exec 8<"$persistent_gate"
      flock -x 8
      completed=$(/bin/sh -c ${shellSingleQuoted(FORWARD_COMPLETE_LEGACY_PROVISION_FENCE)} \\
        tend-legacy-fence-forward-complete "$root" "$lock" "$gate" "$expected_uid" "$anchored" "$persistent_gate")
      [ "$completed" = sealed-v1 ]
      exec 8<&- ;;
    (sealed-v1) ;;
    (*) exit 1 ;;
  esac
  exec 9<&-
  cleaned=$(/bin/sh -c ${shellSingleQuoted(CLEAN_RETIRED_LEGACY_PROVISION_FENCE)} \\
    tend-legacy-fence-clean "$root" "$lock" "$gate" "$expected_uid" "$anchored" "$proc_root")
  [ "$cleaned" = clean-v1 ]
fi
printf 'recovered-v1\\n'
`

const fenceWords = (fence: ProvisionLockIdentity): readonly string[] =>
  [fence.root, fence.lockPath, fence.gatePath, fence.uid, fence.token]

export const legacyFenceObservationCommand = (fence: ProvisionLockIdentity): readonly string[] =>
  ["sh", "-c", OBSERVE_LEGACY_PROVISION_FENCE, "tend-legacy-fence-observe", ...fenceWords(fence)]

export const legacyGateSealCommand = (fence: ProvisionLockIdentity, persistentGatePath: string): readonly string[] =>
  ["sh", "-c", SEAL_LEGACY_PROVISION_GATE, "tend-legacy-gate-seal", ...fenceWords(fence), HOLD_TRANSACTION_LOCK, "/proc", persistentGatePath]

export const legacyFenceForwardCompletionCommand = (fence: ProvisionLockIdentity, persistentGatePath: string): readonly string[] => [
  "sh", "-c", 'exec 9<"$1" 8<"$2"; shift 2; exec "$@"', "tend-legacy-fence-forward", fence.gatePath, persistentGatePath,
  "sh", "-c", FORWARD_COMPLETE_LEGACY_PROVISION_FENCE, "tend-legacy-fence-forward-complete", ...fenceWords(fence), persistentGatePath,
]

export const retiredLegacyFenceCleanupCommand = (fence: ProvisionLockIdentity): readonly string[] =>
  ["sh", "-c", CLEAN_RETIRED_LEGACY_PROVISION_FENCE, "tend-legacy-fence-clean", ...fenceWords(fence), "/proc"]

export const legacyFenceResidueSurveyCommand = (fence: Pick<ProvisionLockIdentity, "root" | "uid">): readonly string[] =>
  ["sh", "-c", SURVEY_LEGACY_FENCE_RESIDUE, "tend-legacy-fence-survey", fence.root, fence.uid]

export const legacyFenceResidueRecoveryCommand = (
  fence: Pick<ProvisionLockIdentity, "root" | "lockPath" | "gatePath" | "uid">,
  persistentGatePath: string,
): readonly string[] =>
  ["sh", "-c", RECOVER_ABANDONED_LEGACY_FENCE_RESIDUE, "tend-legacy-fence-recover", fence.root, fence.lockPath, fence.gatePath, fence.uid, "/proc", persistentGatePath]

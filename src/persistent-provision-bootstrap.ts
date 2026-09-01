/** Create the persistent provision gate only through legacy admission. */

export const BOOTSTRAP_PERSISTENT_PROVISION_GATE = `
set -eu
set -f
umask 077
[ "$#" = 5 ]
home=$1
root=$2
gate=$3
expected_uid=$4
legacy_gate=$5
local_directory="$home/.local"
share_directory="$local_directory/share"
[ "$root" = "$share_directory/dev.michiadas.tend" ]
[ "$gate" = "$root/provision.gate" ]
[ "$legacy_gate" != "$gate" ]
case "$expected_uid" in (*[!0-9]*|'') exit 1;; esac

missing() {
  [ ! -e "$1" ] && [ ! -L "$1" ]
}

owned_directory_is_safe() {
  [ -d "$1" ] || return 1
  [ ! -L "$1" ] || return 1
  [ "$(stat -c %u "$1")" = "$expected_uid" ] || return 1
  mode=$(stat -c %a "$1") || return 1
  [ $((0$mode & 022)) = 0 ] || return 1
}

private_directory_is_exact() {
  owned_directory_is_safe "$1" || return 1
  [ "$(stat -c %a "$1")" = 700 ] || return 1
}

legacy_gate_is_exact() {
  [ -f "$legacy_gate" ] || return 1
  [ ! -L "$legacy_gate" ] || return 1
  [ "$(stat -c %u "$legacy_gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$legacy_gate")" = 600 ] || return 1
  [ "$(stat -c %s "$legacy_gate")" = 0 ] || return 1
  [ "$(stat -c %h "$legacy_gate")" = 1 ] || return 1
  [ -e /proc/$$/fd/9 ] || return 1
  [ "/proc/$$/fd/9" -ef "$legacy_gate" ] || return 1
}

persistent_gate_is_exact() {
  [ -f "$gate" ] || return 1
  [ ! -L "$gate" ] || return 1
  [ "$(stat -c %u "$gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate")" = 600 ] || return 1
  [ "$(stat -c %s "$gate")" = 0 ] || return 1
  [ "$(stat -c %h "$gate")" = 1 ] || return 1
}

ensure_owned_directory() {
  path=$1
  parent=$2
  if missing "$path"; then
    mkdir -- "$path" 2>/dev/null || true
  fi
  owned_directory_is_safe "$path"
  sync -f "$parent"
}

legacy_gate_is_exact
owned_directory_is_safe "$home"
ensure_owned_directory "$local_directory" "$home"
ensure_owned_directory "$share_directory" "$local_directory"
if missing "$root"; then
  mkdir -- "$root" 2>/dev/null || true
fi
private_directory_is_exact "$root"
sync -f "$share_directory"
legacy_gate_is_exact

if missing "$gate"; then
  missing "$root/provision.lock"
  reserved_path=$(find "$root" -mindepth 1 -maxdepth 1 '(' -name 'provision.owner-*' -o -name 'provision.closing-*' ')' -print -quit) || exit 1
  [ -z "$reserved_path" ]
  (set -C; : > "$gate") 2>/dev/null || true
fi
persistent_gate_is_exact
sync -f "$gate"
sync -f "$root"
legacy_gate_is_exact
persistent_gate_is_exact
printf 'bootstrapped-v1\n'
`

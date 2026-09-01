/** Provision and join Tend's daemon implementation on Linux/x64 SSH homes. */

import type {
  SshConnection,
  SshCommandResult,
  SshCustodyProcess,
} from "./machine-ssh"
import { createSshProcessRetirer, remoteUserCommand } from "./machine-ssh"
import { unsupportedMachineMessage } from "./product-copy"
import {
  isMachineUnavailable,
  isStoppedCancellation,
  MachineUnavailable,
  StoppedCancellation,
} from "./machine-failures"
import { startPollBackoff } from "./backoff-schedules"
import { runActivePairTransaction } from "./provision-activation"
import {
  deriveArtifactGeneration,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  decodeArtifactGeneration,
  hasExactKeys,
  isBuildIdentity,
  isRecord,
  type ArtifactGeneration,
} from "./wire-vocabulary"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import {
  type ProvisionGateFileDescriptor,
  wrapProvisionLockCommands,
} from "./provision-lock-command"

export type RemoteDaemonChannel = {
  readonly machineId: string
  readonly socketPath: string
}

export type RemoteDaemonProvisioner = {
  /** Converge the exact remote deployment and install its local tunnel. */
  deploy(): Promise<RemoteDaemonChannel>
  /** Close admission, drain exact transaction release, and relinquish
   * connection-owned work for the subsequent connection-pool stop. */
  stop(): Promise<void>
}

const PREPARE_DIRECTORY = `
set -eu
umask 077
[ ! -L "$1" ]
mkdir -p "$1"
[ -d "$1" ]
[ ! -L "$1" ]
chmod 700 "$1"
[ "$(stat -c %u "$1")" = "$2" ]
`

const INSPECT_PREPARED_DIRECTORY = `
set -eu
if [ ! -e "$1" ] && [ ! -L "$1" ]; then exit 2; fi
[ -d "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$2" ]
[ "$(stat -c %a "$1")" = 700 ]
`

/* Gate rollout and every later operation require legacy provisioners to stay
 * quiescent: a pre-gate holder that has not published either reserved owner
 * name cannot be observed, and a legacy binary run after gate creation would
 * ignore this protocol. Visible legacy ownership fails closed before create. */
const INSPECT_TRANSACTION_GATE = `
set -eu
gate=$1
expected_uid=$2
root=$(dirname "$gate")
[ "$gate" = "$root/provision.gate" ]
if [ ! -e "$gate" ] && [ ! -L "$gate" ]; then
  if [ -e "$root/provision.lock" ] || [ -L "$root/provision.lock" ]; then
    exit 3
  fi
  for candidate in "$root"/provision.owner-*; do
    if [ -e "$candidate" ] || [ -L "$candidate" ]; then exit 3; fi
  done
  for closing in "$root"/provision.closing-*; do
    if [ -e "$closing" ] || [ -L "$closing" ]; then exit 3; fi
  done
  exit 2
fi
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]
`

const PREPARE_TRANSACTION_GATE = `
set -eu
umask 077
gate=$1
expected_uid=$2
root=$(dirname "$gate")
[ "$gate" = "$root/provision.gate" ]
if [ ! -e "$gate" ] && [ ! -L "$gate" ]; then
  [ ! -e "$root/provision.lock" ]
  [ ! -L "$root/provision.lock" ]
  for candidate in "$root"/provision.owner-*; do
    [ ! -e "$candidate" ]
    [ ! -L "$candidate" ]
  done
  for closing in "$root"/provision.closing-*; do
    [ ! -e "$closing" ]
    [ ! -L "$closing" ]
  done
  (set -C; : > "$gate") 2>/dev/null || true
  [ ! -e "$root/provision.lock" ]
  [ ! -L "$root/provision.lock" ]
  for candidate in "$root"/provision.owner-*; do
    [ ! -e "$candidate" ]
    [ ! -L "$candidate" ]
  done
  for closing in "$root"/provision.closing-*; do
    [ ! -e "$closing" ]
    [ ! -L "$closing" ]
  done
fi
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]
sync -f "$gate"
sync -f "$(dirname "$gate")"
`

const ASSERT_EXACT_TRANSACTION_GATE = `[ "$gate" = "$root/provision.gate" ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]`

/** The loader banner is streamed through one bounded parser rather than
 * captured wholesale by the remote shell. Its first line has glibc's exact
 * stable-release suffix; the remaining copyright text participates only in
 * the total bound. */
export const GLIBC_LOADER_VERSION_AWK = `
BEGIN { total = 0; found = 0 }
{
  total += length($0) + 1
  if (total > 4096) exit 1
  if (NR == 1) {
    if ($0 ~ /[[:cntrl:]]/ ||
        $0 !~ / stable release version [0-9][0-9]*[.][0-9][0-9]*[.]$/) exit 1
    version = $0
    sub(/^.* stable release version /, "", version)
    sub(/[.]$/, "", version)
    if (length(version) > 32 ||
        version !~ /^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)$/) exit 1
    split(version, part, /[.]/)
    major = part[1] + 0
    minor = part[2] + 0
    if (!(major > 2 || (major == 2 && minor >= 25))) exit 1
    found = 1
  }
}
END { if (found != 1 || total > 4096) exit 1 }
`

export const GLIBC_LOADER_VERSION_CHECK = `
LC_ALL=C "$loader" --version | LC_ALL=C awk '${GLIBC_LOADER_VERSION_AWK}' >/dev/null
`

/* Linux/x64 alone is not the executable contract. Prove the exact GNU/Linux
 * option surface every later transaction relies on before Tend creates even
 * its private root. The check is deliberately read-only. */
const PREFLIGHT_TARGET = `
set -eu
command -v sh uname stat sha256sum gzip head mv find nohup sed awk cmp readlink curl \
  chmod mkdir rmdir rm cat ln wc kill sleep sort sync grep basename dirname >/dev/null
command -v flock >/dev/null
stat -c %u / >/dev/null
printf '' | sha256sum >/dev/null
gzip --help >/dev/null
[ "$(printf xy | head -c 1)" = x ]
mv -T --help >/dev/null
find /proc/self -maxdepth 0 -printf . | grep -qx .
nohup --help >/dev/null
sync -f /
[ -r /proc/self/status ]
[ -r /proc/self/cmdline ]
curl --help all | grep -q -- '--unix-socket'
exec 8</bin/sh
flock -s 8
if flock -n -x /bin/sh sh -c ':'; then exit 1; fi
flock -u 8
flock -n -x /bin/sh sh -c ':'
flock -u 8
exec 8<&-
kernel=$(uname -r)
[ "\${#kernel}" -le 256 ]
awk -v version="$kernel" 'BEGIN {
  if (version !~ /^[0-9]+[.][0-9]+/) exit 1
  split(version, part, /[^0-9]+/)
  exit !(part[1] > 3 || (part[1] == 3 && part[2] >= 10))
}'
[ -r /proc/cpuinfo ]
grep -qw sse4_2 /proc/cpuinfo
loader=/lib64/ld-linux-x86-64.so.2
[ -x "$loader" ]
${GLIBC_LOADER_VERSION_CHECK}
`

/* The lock owner is a foreground process launched through a dedicated,
 * non-multiplexed SSH connection. Its stdin is an EOF custody tether: normal
 * release closes only that input, while crash recovery still revalidates and
 * stops the exact remote holder. A complete candidate file is hard-linked to
 * the stable lock name, making acquisition atomic without an ownerless mkdir
 * window; no lease or wall clock can steal a live transaction. */
const HOLD_TRANSACTION_LOCK = `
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

/* Commands admitted by one transaction hold the stable gate shared through
 * the original command's exit. The holder's exclusive EOF cleanup therefore
 * cannot make the public lock absent until every admitted command has drained.
 * Re-proving the complete owner under the shared lock rejects commands queued
 * behind cleanup after an old token has lost ownership. */
const runTransactionCommand = (
  gateFileDescriptor: ProvisionGateFileDescriptor,
): string => `
set -eu
root=$1
lock=$2
gate=$3
expected_uid=$4
token=$5
holder=$6
shift 6
[ "$#" -gt 0 ]
closing="$root/provision.closing-$token"
${ASSERT_EXACT_TRANSACTION_GATE}
exec ${gateFileDescriptor}<"$gate"
flock -s ${gateFileDescriptor}
[ "/proc/$$/fd/${gateFileDescriptor}" -ef "$gate" ]
[ ! -e "$closing" ]
[ ! -L "$closing" ]
[ -f "$lock" ]
[ ! -L "$lock" ]
[ "$(stat -c %u "$lock")" = "$expected_uid" ]
[ "$(stat -c %a "$lock")" = 600 ]
[ "$(stat -c %s "$lock")" -le 128 ]
line=$(cat "$lock")
printf '%s\n' "$line" | grep -Eq "^$token [1-9][0-9]{0,9} $expected_uid$"
set -- $line "$@"
[ "$#" -ge 4 ]
[ "$1" = "$token" ]
pid=$2
[ "$3" = "$expected_uid" ]
candidate="$root/provision.owner-$token"
[ -f "$candidate" ]
[ ! -L "$candidate" ]
[ "$(stat -c %u "$candidate")" = "$expected_uid" ]
[ "$(stat -c %a "$candidate")" = 600 ]
[ "$(stat -c %s "$candidate")" -le 128 ]
[ "$candidate" -ef "$lock" ]
[ ! -e "$closing" ]
[ ! -L "$closing" ]
[ -r "/proc/$pid/status" ]
[ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ]
printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"
shift 3
exec "$@"
`

const INSPECT_TRANSACTION_LOCK = `
set -eu
root=$1
lock=$2
expected_uid=$3
wanted_token=$4
holder=$5
gate=$6
${ASSERT_EXACT_TRANSACTION_GATE}
if [ ! -e "$lock" ] && [ ! -L "$lock" ]; then printf 'missing\n'; exit 0; fi
[ -f "$lock" ]
[ ! -L "$lock" ]
[ "$(stat -c %u "$lock")" = "$expected_uid" ]
[ "$(stat -c %a "$lock")" = 600 ]
[ "$(stat -c %s "$lock")" -le 128 ]
line=$(cat "$lock")
set -- $line
[ "$#" = 3 ]
case "$1" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#1}" = 32 ]
printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{0,9}$'
[ "$3" = "$expected_uid" ]
candidate="$root/provision.owner-$1"
[ -f "$candidate" ]
[ ! -L "$candidate" ]
[ "$candidate" -ef "$lock" ]
if [ -r "/proc/$2/status" ] &&
   [ "$(awk '/^Uid:/{print $2}' "/proc/$2/status")" = "$expected_uid" ] &&
   printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$1" "$gate" | cmp -s - "/proc/$2/cmdline"; then
  if [ "$1" = "$wanted_token" ]; then printf 'mine\n'; else printf 'busy\n'; fi
else
  printf 'stale\n'
fi
`

const INSPECT_TRANSACTION_HOLDER = `
set -eu
root=$1
lock=$2
expected_uid=$3
token=$4
holder=$5
proc_root=$6
gate=$7
${ASSERT_EXACT_TRANSACTION_GATE}
for status in "$proc_root"/[1-9]*/status; do
  pid=\${status#"$proc_root"/}
  pid=\${pid%/status}
  cmdline="$proc_root/$pid/cmdline"
  [ -r "$status" ] || continue
  [ -r "$cmdline" ] || continue
  [ "$(awk '/^Uid:/{print $2}' "$status")" = "$expected_uid" ] || continue
  if printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "$cmdline"; then
    printf 'present\n'
    exit 0
  fi
done
printf 'missing\n'
`

const RECOVER_STALE_LOCK = `
set -eu
root=$1
lock=$2
expected_uid=$3
holder=$4
gate=$5
${ASSERT_EXACT_TRANSACTION_GATE}
exec 9<"$gate"
flock -x 9
[ "/proc/$$/fd/9" -ef "$gate" ]
[ -f "$lock" ]
[ ! -L "$lock" ]
[ "$(stat -c %u "$lock")" = "$expected_uid" ]
[ "$(stat -c %a "$lock")" = 600 ]
[ "$(stat -c %s "$lock")" -le 128 ]
line=$(cat "$lock")
set -- $line
[ "$#" = 3 ]
token=$1
pid=$2
case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
[ "\${#token}" = 32 ]
printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
[ "$3" = "$expected_uid" ]
candidate="$root/provision.owner-$token"
closing="$root/provision.closing-$token"
[ -f "$candidate" ]
[ ! -L "$candidate" ]
[ "$(stat -c %u "$candidate")" = "$expected_uid" ]
[ "$(stat -c %a "$candidate")" = 600 ]
[ "$(stat -c %s "$candidate")" -le 128 ]
[ "$candidate" -ef "$lock" ]
if [ -e "$closing" ] || [ -L "$closing" ]; then
  [ -f "$closing" ]
  [ ! -L "$closing" ]
  [ "$(stat -c %u "$closing")" = "$expected_uid" ]
  [ "$(stat -c %a "$closing")" = 600 ]
  [ "$(stat -c %s "$closing")" -le 128 ]
  [ "$(stat -c %h "$closing")" = 1 ]
  [ "$(cat "$closing")" = "$token $pid $expected_uid" ]
fi
if [ -r "/proc/$pid/status" ] &&
   [ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ] &&
   printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"; then
  exit 75
fi
rm -f -- "$lock" "$candidate" "$closing"
sync -f "$root"
`

/* Retire only the exact holder named by this transaction. A partition can
 * leave the remote process alive after the dedicated local SSH process exits,
 * so remote identity is re-proved immediately before each signal. Cleanup is
 * left to the holder's TERM trap or the final exact stale-lock recovery. */
const STOP_TRANSACTION_LOCK = `
set -eu
root=$1
lock=$2
expected_uid=$3
wanted_token=$4
holder=$5
proc_root=$6
signal_command=$7
gate=$8
gate_is_exact() {
  [ "$gate" = "$root/provision.gate" ] || return 1
  [ -f "$gate" ] || return 1
  [ ! -L "$gate" ] || return 1
  [ "$(stat -c %u "$gate")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$gate")" = 600 ] || return 1
  [ "$(stat -c %s "$gate")" = 0 ] || return 1
  [ "$(stat -c %h "$gate")" = 1 ] || return 1
}
lock_is_exact() {
  [ -f "$lock" ] || return 1
  [ ! -L "$lock" ] || return 1
  [ "$(stat -c %u "$lock")" = "$expected_uid" ] || return 1
  [ "$(stat -c %a "$lock")" = 600 ] || return 1
  [ "$(stat -c %s "$lock")" -le 128 ] || return 1
  line=$(cat "$lock") || return 1
  set -- $line
  [ "$#" = 3 ] || return 1
  [ "$1" = "$wanted_token" ] || return 1
  case "$1" in (*[!0-9a-f]*|'') return 1;; esac
  [ "\${#1}" = 32 ] || return 1
  printf '%s\n' "$2" | grep -Eq '^[1-9][0-9]{0,9}$' || return 1
  [ "$3" = "$expected_uid" ] || return 1
  candidate="$root/provision.owner-$1"
  [ -f "$candidate" ] || return 1
  [ ! -L "$candidate" ] || return 1
  [ "$candidate" -ef "$lock" ] || return 1
  lock_pid=$2
}
holder_is_exact() {
  [ -r "$proc_root/$lock_pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$lock_pid/status")" = "$expected_uid" ] || return 1
  printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$wanted_token" "$gate" | cmp -s - "$proc_root/$lock_pid/cmdline"
}
ownership_is_exact() {
  gate_is_exact || return 1
  lock_is_exact || return 1
  holder_is_exact
}
ownership_is_exact
"$signal_command" -TERM "$lock_pid"
attempt=0
while holder_is_exact && [ "$attempt" -lt 20 ]; do
  attempt=$((attempt + 1))
  sleep 0.1
done
if holder_is_exact; then
  exec 9<"$gate"
  flock -x 9
  gate_is_exact
  [ "/proc/$$/fd/9" -ef "$gate" ]
  ownership_is_exact
  "$signal_command" -KILL "$lock_pid"
  attempt=0
  while holder_is_exact && [ "$attempt" -lt 10 ]; do
    attempt=$((attempt + 1))
    sleep 0.1
  done
  if holder_is_exact; then exit 1; fi
fi
`

/* Recover only names created by Tend's activation transaction. A generation
 * is usable only when its complete manifest agrees with both exact files.
 * Previous wins over incoming: rollback preserves the last proven active
 * pair; a complete incoming is used only when no previous generation exists. */
const RECOVER_TRANSACTION_STATE = `
set -eu
root=$1
expected_uid=$2
holder=$3
gate=$4
active="$root/active"
validate_gate() {
  [ "$gate" = "$root/provision.gate" ]
  [ -f "$gate" ]
  [ ! -L "$gate" ]
  [ "$(stat -c %u "$gate")" = "$expected_uid" ]
  [ "$(stat -c %a "$gate")" = 600 ]
  [ "$(stat -c %s "$gate")" = 0 ]
  [ "$(stat -c %h "$gate")" = 1 ]
}
validate_gate
safe_generation() {
  dir=$1
  [ -d "$dir" ]
  [ ! -L "$dir" ]
  [ "$(stat -c %u "$dir")" = "$expected_uid" ]
  [ "$(stat -c %a "$dir")" = 700 ]
  count=$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)
  [ "$count" -le 4 ]
  for name in runtime daemon.mjs manifest manifest.incoming; do
    path="$dir/$name"
    if [ -e "$path" ] || [ -L "$path" ]; then
      [ -f "$path" ]
      [ ! -L "$path" ]
      [ "$(stat -c %u "$path")" = "$expected_uid" ]
      case "$name" in
        runtime)
          [ "$(stat -c %a "$path")" = 700 ]
          [ "$(stat -c %s "$path")" -gt 0 ]
          [ "$(stat -c %s "$path")" -le 268435456 ] ;;
        daemon.mjs)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -gt 0 ]
          [ "$(stat -c %s "$path")" -le 1048576 ] ;;
        manifest|manifest.incoming)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -le 145 ] ;;
      esac
    fi
  done
  for listed in $(find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
    case "$listed" in
      runtime|daemon.mjs|manifest|manifest.incoming) ;;
      *) return 1 ;;
    esac
  done
}
valid_generation() {
  dir=$1
  safe_generation "$dir"
  [ -f "$dir/runtime" ]
  [ -f "$dir/daemon.mjs" ]
  manifest_valid() {
    manifest=$1
    [ -f "$manifest" ]
    [ ! -L "$manifest" ]
    [ "$(stat -c %u "$manifest")" = "$expected_uid" ]
    [ "$(stat -c %a "$manifest")" = 600 ]
    [ "$(stat -c %s "$manifest")" = 145 ]
    [ "$(wc -l < "$manifest")" = 2 ]
    runtime_digest=$(sed -n 's/^runtime \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest")
    bundle_digest=$(sed -n 's/^daemon \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest")
    [ -n "$runtime_digest" ]
    [ -n "$bundle_digest" ]
    [ "$(stat -c %s "$dir/runtime")" -le 268435456 ]
    actual=$(sha256sum "$dir/runtime"); actual=\${actual%% *}
    [ "$actual" = "$runtime_digest" ]
    [ "$(stat -c %s "$dir/daemon.mjs")" -le 1048576 ]
    actual=$(sha256sum "$dir/daemon.mjs"); actual=\${actual%% *}
    [ "$actual" = "$bundle_digest" ]
  }
  if ! manifest_valid "$dir/manifest"; then
    manifest_valid "$dir/manifest.incoming"
    rm -f -- "$dir/manifest"
    mv -T -- "$dir/manifest.incoming" "$dir/manifest"
    sync -f "$dir"
  fi
  manifest_valid "$dir/manifest"
  if [ -e "$dir/manifest.incoming" ]; then rm -f -- "$dir/manifest.incoming"; fi
}
remove_generation() {
  dir=$1
  safe_generation "$dir"
  rm -f -- "$dir/runtime" "$dir/daemon.mjs" "$dir/manifest" "$dir/manifest.incoming"
  rmdir -- "$dir"
}
# Classify names before filtering them into the exact generation inventory.
# A reserved prefix with any malformed suffix fails before recovery mutates.
find "$root" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
  while IFS= read -r name; do
    case "$name" in
      active.incoming-*|active.previous-*)
        printf '%s\n' "$name" |
          grep -q '^active\\.\\(incoming\\|previous\\)-[0-9a-f]\\{16\\}$' || exit 1 ;;
    esac
  done
generations() {
  find "$root" -mindepth 1 -maxdepth 1 \\( -name 'active.incoming-*' -o -name 'active.previous-*' \\) -printf '%f\n' |
    sed -n '/^active\\.\\(incoming\\|previous\\)-[0-9a-f]\\{16\\}$/p' | sort
}
for name in $(generations); do
  safe_generation "$root/$name"
done

# Inventory every other exact Tend recovery name before any rollback,
# promotion, or cleanup mutates the private root.
artifacts="$root/artifacts"
if [ -e "$artifacts" ] || [ -L "$artifacts" ]; then
  [ -d "$artifacts" ]
  [ ! -L "$artifacts" ]
  [ "$(stat -c %u "$artifacts")" = "$expected_uid" ]
  [ "$(stat -c %a "$artifacts")" = 700 ]
  validate_cache_file() {
    path=$1
    mode=$2
    maximum=$3
    [ -f "$path" ]
    [ ! -L "$path" ]
    [ "$(stat -c %u "$path")" = "$expected_uid" ]
    [ "$(stat -c %a "$path")" = "$mode" ]
    [ "$(stat -c %s "$path")" -le "$maximum" ]
  }
  validate_cache_directory() {
    dir=$1
    [ -d "$dir" ]
    [ ! -L "$dir" ]
    [ "$(stat -c %u "$dir")" = "$expected_uid" ]
    [ "$(stat -c %a "$dir")" = 700 ]
  }
  validate_cache_entry() {
    name=$1
    dir="$artifacts/$name"
    case "$name" in
      bun-*)
        if printf '%s\n' "$name" | grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$'; then
          [ "\${#name}" -le 127 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 2 ]
          find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
            while IFS= read -r entry; do
              case "$entry" in
                runtime.gz) validate_cache_file "$dir/$entry" 600 67108864 ;;
                runtime) validate_cache_file "$dir/$entry" 700 268435456 ;;
                *) exit 1 ;;
              esac
            done
        elif printf '%s\n' "$name" | grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$'; then
          [ "\${#name}" -le 101 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
          validate_cache_file "$dir/runtime" 700 268435456
          [ "$(stat -c %s "$dir/runtime")" -gt 0 ]
        else
          exit 1
        fi ;;
      daemon-*)
        if printf '%s\n' "$name" | grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$'; then
          [ "\${#name}" -le 162 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 1 ]
          find "$dir" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
            while IFS= read -r entry; do
              case "$entry" in
                daemon.mjs) validate_cache_file "$dir/$entry" 600 1048576 ;;
                *) exit 1 ;;
              esac
            done
        elif printf '%s\n' "$name" | grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$'; then
          [ "\${#name}" -le 136 ]
          validate_cache_directory "$dir"
          [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
          validate_cache_file "$dir/daemon.mjs" 600 1048576
          [ "$(stat -c %s "$dir/daemon.mjs")" -gt 0 ]
        else
          exit 1
        fi ;;
    esac
  }
  find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
    while IFS= read -r name; do
      case "$name" in
        bun-*|daemon-*) validate_cache_entry "$name" ;;
      esac
    done
  find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' |
    sed -n '/^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p; /^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p' | sort |
    while read -r name; do
      stage="$artifacts/$name"
      [ -d "$stage" ]
      [ ! -L "$stage" ]
      [ "$(stat -c %u "$stage")" = "$expected_uid" ]
      [ "$(stat -c %a "$stage")" = 700 ]
      [ "$(find "$stage" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 3 ]
      for entry in $(find "$stage" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
        case "$entry" in runtime.gz|runtime|daemon.mjs) ;;
          *) exit 1 ;;
        esac
        path="$stage/$entry"
        [ -f "$path" ]
        [ ! -L "$path" ]
        [ "$(stat -c %u "$path")" = "$expected_uid" ]
        case "$entry" in
          runtime.gz)
            [ "$(stat -c %a "$path")" = 600 ]
            [ "$(stat -c %s "$path")" -le 67108864 ] ;;
          runtime)
            [ "$(stat -c %a "$path")" = 700 ]
            [ "$(stat -c %s "$path")" -le 268435456 ] ;;
          daemon.mjs)
            [ "$(stat -c %a "$path")" = 600 ]
            [ "$(stat -c %s "$path")" -le 1048576 ] ;;
        esac
      done
    done
fi
lock="$root/provision.lock"
find "$root" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
  while IFS= read -r name; do
    case "$name" in
      provision.gate) validate_gate ;;
      provision.closing-*)
        printf '%s\n' "$name" |
          grep -q '^provision\\.closing-[0-9a-f]\\{32\\}$' || exit 1
        closing="$root/$name"
        [ -f "$closing" ]
        [ ! -L "$closing" ]
        [ "$(stat -c %u "$closing")" = "$expected_uid" ]
        [ "$(stat -c %a "$closing")" = 600 ]
        [ "$(stat -c %s "$closing")" -le 128 ]
        [ "$(stat -c %h "$closing")" = 1 ]
        line=$(cat "$closing")
        set -- $line
        [ "$#" = 3 ]
        token=$1
        pid=$2
        [ "provision.closing-$token" = "$name" ]
        printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
        [ "$3" = "$expected_uid" ] ;;
      provision.owner-*)
        printf '%s\n' "$name" |
          grep -q '^provision\\.owner-[0-9a-f]\\{32\\}$' || exit 1
        candidate="$root/$name"
        [ -f "$candidate" ]
        [ ! -L "$candidate" ]
        [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
        [ "$(stat -c %a "$candidate")" = 600 ]
        [ "$(stat -c %s "$candidate")" -le 128 ]
        # An empty candidate is an aborted write (a full disk, a holder
        # killed between create and print): a holder writes its three words
        # before it ever links, so an empty file is never the lock's other
        # name. It is junk, not evidence — remove it rather than refuse every
        # recovery after it forever (dev-brian, 2026-08-28).
        if [ "$(stat -c %s "$candidate")" = 0 ] && ! [ "$candidate" -ef "$root/provision.lock" ]; then
          rm -f -- "$candidate"
          continue
        fi
        line=$(cat "$candidate")
        set -- $line
        [ "$#" = 3 ]
        token=$1
        pid=$2
        [ "provision.owner-$token" = "$name" ]
        printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
        [ "$3" = "$expected_uid" ] ;;
    esac
  done
find "$root" -mindepth 1 -maxdepth 1 -name 'provision.owner-*' -printf '%f\n' |
  sed -n '/^provision\\.owner-[0-9a-f]\\{32\\}$/p' | sort |
  while read -r name; do
    candidate="$root/$name"
    [ -f "$candidate" ]
    [ ! -L "$candidate" ]
    [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
    [ "$(stat -c %a "$candidate")" = 600 ]
    [ "$(stat -c %s "$candidate")" -le 128 ]
  done
active_state=missing
if [ -e "$active" ] || [ -L "$active" ]; then
  if valid_generation "$active"; then
    active_state=valid
  else
    safe_generation "$active"
    active_state=invalid
  fi
else
  restore=""
  for name in $(generations | sed -n '/^active\.previous-/p'); do
    if valid_generation "$root/$name"; then restore="$root/$name"; fi
  done
  if [ -z "$restore" ]; then
    for name in $(generations | sed -n '/^active\.incoming-/p'); do
      if valid_generation "$root/$name"; then restore="$root/$name"; fi
    done
  fi
  if [ -n "$restore" ]; then
    mv -T -- "$restore" "$active"
    sync -f "$root"
    active_state=valid
  fi
fi
if [ "$active_state" != invalid ]; then
  for name in $(generations); do
    remove_generation "$root/$name"
  done
fi

artifacts="$root/artifacts"
if [ -e "$artifacts" ] || [ -L "$artifacts" ]; then
  [ -d "$artifacts" ]
  [ ! -L "$artifacts" ]
  [ "$(stat -c %u "$artifacts")" = "$expected_uid" ]
  [ "$(stat -c %a "$artifacts")" = 700 ]
  stages() {
    find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' |
      sed -n '/^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p; /^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}\\.incoming-[0-9a-f]\\{16\\}$/p' | sort
  }
  for name in $(stages); do
    stage="$artifacts/$name"
    [ -d "$stage" ]
    [ ! -L "$stage" ]
    [ "$(stat -c %u "$stage")" = "$expected_uid" ]
    [ "$(stat -c %a "$stage")" = 700 ]
    [ "$(find "$stage" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 3 ]
    for entry in $(find "$stage" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
      case "$entry" in runtime.gz|runtime|daemon.mjs) ;;
        *) exit 1 ;;
      esac
      path="$stage/$entry"
      [ -f "$path" ]
      [ ! -L "$path" ]
      [ "$(stat -c %u "$path")" = "$expected_uid" ]
      case "$entry" in
        runtime.gz)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -le 67108864 ] ;;
        runtime)
          [ "$(stat -c %a "$path")" = 700 ]
          [ "$(stat -c %s "$path")" -le 268435456 ] ;;
        daemon.mjs)
          [ "$(stat -c %a "$path")" = 600 ]
          [ "$(stat -c %s "$path")" -le 1048576 ] ;;
      esac
    done
  done
  for name in $(stages); do
    stage="$artifacts/$name"
    rm -f -- "$stage/runtime.gz" "$stage/runtime" "$stage/daemon.mjs"
    rmdir -- "$stage"
  done
fi

lock="$root/provision.lock"
owners() {
  find "$root" -mindepth 1 -maxdepth 1 -name 'provision.owner-*' -printf '%f\n' |
    sed -n '/^provision\\.owner-[0-9a-f]\\{32\\}$/p' | sort
}
for name in $(owners); do
  candidate="$root/$name"
  [ -f "$candidate" ]
  [ ! -L "$candidate" ]
  [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
  [ "$(stat -c %a "$candidate")" = 600 ]
  [ "$(stat -c %s "$candidate")" -le 128 ]
done
owners | while read -r name; do
    candidate="$root/$name"
    if [ -f "$lock" ] && [ ! -L "$lock" ] && [ "$candidate" -ef "$lock" ]; then continue; fi
    [ -f "$candidate" ]
    [ ! -L "$candidate" ]
    [ "$(stat -c %u "$candidate")" = "$expected_uid" ]
    [ "$(stat -c %a "$candidate")" = 600 ]
    [ "$(stat -c %s "$candidate")" -le 128 ]
    line=$(cat "$candidate")
    set -- $line
    [ "$#" = 3 ]
    token=$1
    pid=$2
    case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
    [ "\${#token}" = 32 ]
    [ "provision.owner-$token" = "$name" ]
    printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
    [ "$3" = "$expected_uid" ]
    if [ -r "/proc/$pid/status" ] &&
       [ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ] &&
       printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"; then
      continue
    fi
    rm -f -- "$candidate"
  done
find "$root" -mindepth 1 -maxdepth 1 -name 'provision.closing-*' -printf '%f\n' |
  sed -n '/^provision\\.closing-[0-9a-f]\\{32\\}$/p' | sort |
  while read -r name; do
    closing="$root/$name"
    line=$(cat "$closing")
    set -- $line
    [ "$#" = 3 ]
    token=$1
    pid=$2
    case "$token" in (*[!0-9a-f]*|'') exit 1;; esac
    [ "\${#token}" = 32 ]
    [ "provision.closing-$token" = "$name" ]
    printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
    [ "$3" = "$expected_uid" ]
    if [ -r "/proc/$pid/status" ] &&
       [ "$(awk '/^Uid:/{print $2}' "/proc/$pid/status")" = "$expected_uid" ] &&
       printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$pid/cmdline"; then
      exit 1
    fi
    rm -f -- "$closing"
  done
printf '%s\n' "$active_state"
`

/* Recovery validates the complete reserved namespace before changing it, but
 * local artifact custody must come first whenever that validated recovery can
 * publish, remove, or restore anything. This read-only precheck is deliberately
 * conservative: any crash-visible generation, upload stage, non-holder owner,
 * or temporary active manifest requires the carried artifacts before recovery. */
const RECOVERY_MUTATION_CHECK = `
set -eu
root=$1
lock=$2
gate=$3
expected_uid=$4
${ASSERT_EXACT_TRANSACTION_GATE}
active="$root/active"
if [ -e "$active/manifest.incoming" ] || [ -L "$active/manifest.incoming" ]; then
  exit 2
fi
if find "$root" -mindepth 1 -maxdepth 1 -name 'active.incoming-*' -print | grep -q . ||
   find "$root" -mindepth 1 -maxdepth 1 -name 'active.previous-*' -print | grep -q .; then
  exit 2
fi
artifacts="$root/artifacts"
if [ -e "$artifacts" ] || [ -L "$artifacts" ]; then
  [ -d "$artifacts" ]
  [ ! -L "$artifacts" ]
  if find "$artifacts" -mindepth 1 -maxdepth 1 -name 'bun-*.incoming-*' -print | grep -q . ||
     find "$artifacts" -mindepth 1 -maxdepth 1 -name 'daemon-*.incoming-*' -print | grep -q .; then
    exit 2
  fi
fi
for candidate in "$root"/provision.owner-*; do
  [ -e "$candidate" ] || [ -L "$candidate" ] || continue
  if [ -f "$lock" ] && [ ! -L "$lock" ] &&
     [ -f "$candidate" ] && [ ! -L "$candidate" ] &&
     [ "$candidate" -ef "$lock" ]; then
    continue
  fi
  exit 2
done
for closing in "$root"/provision.closing-*; do
  [ -e "$closing" ] || [ -L "$closing" ] || continue
  exit 2
done
exit 0
`

/* An invalid active directory is kept in place until any daemon whose argv
 * names it has been retired. Only then may the locked transaction discard
 * that exact, owner-held Tend shape and recover a previous generation. */
const DISCARD_INVALID_ACTIVE = `
set -eu
active=$1
expected_uid=$2
[ -d "$active" ]
[ ! -L "$active" ]
[ "$(stat -c %u "$active")" = "$expected_uid" ]
[ "$(stat -c %a "$active")" = 700 ]
[ "$(find "$active" -mindepth 1 -maxdepth 1 -printf . | wc -c)" -le 4 ]
for name in $(find "$active" -mindepth 1 -maxdepth 1 -printf '%f\n'); do
  case "$name" in runtime|daemon.mjs|manifest|manifest.incoming) ;;
    *) exit 1 ;;
  esac
  [ -f "$active/$name" ]
  [ ! -L "$active/$name" ]
  [ "$(stat -c %u "$active/$name")" = "$expected_uid" ]
  case "$name" in
    runtime)
      [ "$(stat -c %a "$active/$name")" = 700 ]
      [ "$(stat -c %s "$active/$name")" -le 268435456 ] ;;
    daemon.mjs)
      [ "$(stat -c %a "$active/$name")" = 600 ]
      [ "$(stat -c %s "$active/$name")" -le 1048576 ] ;;
    manifest|manifest.incoming)
      [ "$(stat -c %a "$active/$name")" = 600 ]
      [ "$(stat -c %s "$active/$name")" -le 145 ] ;;
  esac
done
manifest_valid() {
  manifest=$1
  [ -f "$active/runtime" ]
  [ -f "$active/daemon.mjs" ]
  [ -f "$manifest" ]
  [ ! -L "$manifest" ]
  [ "$(stat -c %u "$manifest")" = "$expected_uid" ]
  [ "$(stat -c %a "$manifest")" = 600 ]
  [ "$(stat -c %s "$manifest")" = 145 ]
  [ "$(wc -l < "$manifest")" = 2 ]
  runtime_digest=$(sed -n 's/^runtime \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest")
  bundle_digest=$(sed -n 's/^daemon \\([0-9a-f]\\{64\\}\\)$/\\1/p' "$manifest")
  [ -n "$runtime_digest" ]
  [ -n "$bundle_digest" ]
  [ "$(stat -c %s "$active/runtime")" -le 268435456 ]
  actual=$(sha256sum "$active/runtime"); actual=\${actual%% *}
  [ "$actual" = "$runtime_digest" ]
  [ "$(stat -c %s "$active/daemon.mjs")" -le 1048576 ]
  actual=$(sha256sum "$active/daemon.mjs"); actual=\${actual%% *}
  [ "$actual" = "$bundle_digest" ]
}
if manifest_valid "$active/manifest" || manifest_valid "$active/manifest.incoming"; then
  exit 1
fi
rm -f -- "$active/runtime" "$active/daemon.mjs" "$active/manifest" "$active/manifest.incoming"
rmdir -- "$active"
sync -f "$(dirname "$active")"
`

/* Keep the active hard-linked inode plus at most two validated, unreferenced
 * generations of each cache kind. Any malformed Tend-pattern entry fails
 * closed instead of becoming an unsafe recursive-delete target. */
const GC_ARTIFACT_CACHE = `
set -eu
root=$1
expected_uid=$2
active=$3
gate="$root/provision.gate"
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$expected_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %s "$gate")" = 0 ]
[ "$(stat -c %h "$gate")" = 1 ]
artifacts="$root/artifacts"
if [ ! -e "$artifacts" ] && [ ! -L "$artifacts" ]; then exit 0; fi
[ -d "$artifacts" ]
[ ! -L "$artifacts" ]
[ "$(stat -c %u "$artifacts")" = "$expected_uid" ]
[ "$(stat -c %a "$artifacts")" = 700 ]
# Validate the complete reserved namespace before selecting any prune target.
find "$artifacts" -mindepth 1 -maxdepth 1 -printf '%f\n' | sort |
  while IFS= read -r base; do
    case "$base" in
      bun-*)
        printf '%s\n' "$base" |
          grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$' || exit 1
        [ "\${#base}" -le 101 ]
        filename=runtime
        file_mode=700
        maximum=268435456 ;;
      daemon-*)
        printf '%s\n' "$base" |
          grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$' || exit 1
        [ "\${#base}" -le 136 ]
        filename=daemon.mjs
        file_mode=600
        maximum=1048576 ;;
      *) continue ;;
    esac
    dir="$artifacts/$base"
    [ -d "$dir" ]
    [ ! -L "$dir" ]
    [ "$(stat -c %u "$dir")" = "$expected_uid" ]
    [ "$(stat -c %a "$dir")" = 700 ]
    [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
    file="$dir/$filename"
    [ -f "$file" ]
    [ ! -L "$file" ]
    [ "$(stat -c %u "$file")" = "$expected_uid" ]
    [ "$(stat -c %a "$file")" = "$file_mode" ]
    [ "$(stat -c %s "$file")" -gt 0 ]
    [ "$(stat -c %s "$file")" -le "$maximum" ]
  done
prune() {
  prefix=$1
  filename=$2
  # Pipeline stages run in separate shells. Derive validation facts in the
  # function body so both the candidate producer and consumer inherit them.
  case "$prefix" in
    bun)
      file_mode=700
      maximum=268435456 ;;
    daemon)
      file_mode=600
      maximum=1048576 ;;
    *) exit 1 ;;
  esac
  active_file="$active/$filename"
  for dir in "$artifacts"/$prefix-*; do
    [ -e "$dir" ] || [ -L "$dir" ] || continue
    base=$(basename "$dir")
    case "$prefix" in
      bun)
        printf '%s\n' "$base" | grep -q '^bun-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$' || exit 1
        ;;
      daemon)
        printf '%s\n' "$base" | grep -q '^daemon-[0-9A-Za-z._+-]\\+-[0-9a-f]\\{64\\}$' || exit 1
        ;;
      *) exit 1 ;;
    esac
    [ -d "$dir" ]
    [ ! -L "$dir" ]
    [ "$(stat -c %u "$dir")" = "$expected_uid" ]
    [ "$(stat -c %a "$dir")" = 700 ]
    [ "$(find "$dir" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 1 ]
    file="$dir/$filename"
    [ -f "$file" ]
    [ ! -L "$file" ]
    [ "$(stat -c %u "$file")" = "$expected_uid" ]
    [ "$(stat -c %a "$file")" = "$file_mode" ]
    [ "$(stat -c %s "$file")" -gt 0 ]
    [ "$(stat -c %s "$file")" -le "$maximum" ]
    if [ -f "$active_file" ] && [ "$file" -ef "$active_file" ]; then continue; fi
    printf '%s %s\n' "$(stat -c %Y "$dir")" "$base"
  done | sort -rn | awk 'NR > 2 { print $2 }' | while read -r base; do
    dir="$artifacts/$base"
    file="$dir/$filename"
    [ -d "$dir" ]
    [ ! -L "$dir" ]
    [ "$(stat -c %u "$dir")" = "$expected_uid" ]
    [ "$(stat -c %a "$dir")" = 700 ]
    [ -f "$file" ]
    [ ! -L "$file" ]
    [ "$(stat -c %u "$file")" = "$expected_uid" ]
    [ "$(stat -c %a "$file")" = "$file_mode" ]
    [ "$(stat -c %s "$file")" -gt 0 ]
    [ "$(stat -c %s "$file")" -le "$maximum" ]
    if [ -f "$active_file" ] && [ "$file" -ef "$active_file" ]; then exit 1; fi
    rm -f -- "$file"
    rmdir -- "$dir"
  done
}
prune bun runtime
prune daemon daemon.mjs
`

const MAKE_ARTIFACT_STAGE = `
set -eu
umask 077
[ ! -e "$1" ]
[ ! -L "$1" ]
mkdir "$1"
chmod 700 "$1"
[ "$(stat -c %u "$1")" = "$2" ]
`

const UPLOAD_FILE = `
set -eu
umask 077
set -C
cat > "$1"
chmod 600 "$1"
`

const ARTIFACT_STATE = `
set -eu
[ ! -L "$1" ]
if [ ! -e "$1" ]; then exit 2; fi
[ -d "$1" ]
[ "$(stat -c %u "$1")" = "$3" ]
[ "$(stat -c %a "$1")" = 700 ]
[ -f "$2" ]
[ ! -L "$2" ]
[ "$(stat -c %u "$2")" = "$3" ]
[ "$(stat -c %a "$2")" = "$6" ]
[ "$(stat -c %s "$2")" = "$5" ]
actual=$(sha256sum "$2")
actual=\${actual%% *}
[ "$actual" = "$4" ]
`

const INSTALL_RUNTIME = `
set -eu
set -C
[ -d "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$4" ]
[ "$(stat -c %a "$1")" = 700 ]
[ -f "$2" ]
[ ! -L "$2" ]
[ "$(stat -c %u "$2")" = "$4" ]
[ "$(stat -c %a "$2")" = 600 ]
[ "$(stat -c %s "$2")" = "$7" ]
actual=$(sha256sum "$2")
actual=\${actual%% *}
[ "$actual" = "$5" ]
# POSIX sh exposes only the final pipeline command's status, so head can mask
# a gzip failure. The exact expanded size and digest below are the promotion
# gate; no pipeline status is trusted as the proof of complete expansion.
gzip -cd -- "$2" | head -c "$(( $8 + 1 ))" > "$3"
chmod 700 "$3"
[ "$(stat -c %u "$3")" = "$4" ]
[ "$(stat -c %s "$3")" = "$8" ]
actual=$(sha256sum "$3")
actual=\${actual%% *}
[ "$actual" = "$6" ]
rm -f -- "$2"
[ ! -e "$9" ]
[ ! -L "$9" ]
mv -T -- "$1" "$9"
`

const INSTALL_BUNDLE = `
set -eu
[ -d "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$3" ]
[ "$(stat -c %a "$1")" = 700 ]
[ -f "$2" ]
[ ! -L "$2" ]
[ "$(stat -c %u "$2")" = "$3" ]
[ "$(stat -c %a "$2")" = 600 ]
[ "$(stat -c %s "$2")" = "$5" ]
actual=$(sha256sum "$2")
actual=\${actual%% *}
[ "$actual" = "$4" ]
[ ! -e "$6" ]
[ ! -L "$6" ]
mv -T -- "$1" "$6"
`

const CLEAN_ARTIFACT_STAGE = `
set -eu
[ ! -L "$1" ]
if [ ! -e "$1" ]; then exit 0; fi
[ -d "$1" ]
rm -f -- "$1/runtime.gz" "$1/runtime" "$1/daemon.mjs"
rmdir -- "$1"
`

const PREPARE_ACTIVE_GENERATION = `
set -eu
umask 077
[ -f "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$4" ]
[ -f "$2" ]
[ ! -L "$2" ]
[ "$(stat -c %u "$2")" = "$4" ]
[ ! -e "$3" ]
[ ! -L "$3" ]
mkdir "$3"
chmod 700 "$3"
ln "$1" "$3/runtime"
ln "$2" "$3/daemon.mjs"
sync -f "$3"
`

const WRITE_ACTIVE_MANIFEST_TEMP = `
set -eu
set -C
stage=$1
expected_uid=$2
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
[ "$(stat -c %a "$stage")" = 700 ]
[ ! -e "$stage/manifest.incoming" ]
[ ! -L "$stage/manifest.incoming" ]
printf 'runtime %s\ndaemon %s\n' "$3" "$4" > "$stage/manifest.incoming"
chmod 600 "$stage/manifest.incoming"
sync -f "$stage/manifest.incoming"
`

const PUBLISH_ACTIVE_MANIFEST = `
set -eu
stage=$1
expected_uid=$2
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
[ -f "$stage/manifest.incoming" ]
[ ! -L "$stage/manifest.incoming" ]
[ "$(stat -c %u "$stage/manifest.incoming")" = "$expected_uid" ]
[ ! -e "$stage/manifest" ]
[ ! -L "$stage/manifest" ]
mv -T -- "$stage/manifest.incoming" "$stage/manifest"
sync -f "$stage"
`

const MOVE_ACTIVE_TO_PREVIOUS = `
set -eu
active=$1
previous=$2
expected_uid=$3
[ ! -e "$previous" ]
[ ! -L "$previous" ]
if [ -e "$active" ] || [ -L "$active" ]; then
  [ -d "$active" ]
  [ ! -L "$active" ]
  [ "$(stat -c %u "$active")" = "$expected_uid" ]
  [ "$(find "$active" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 3 ]
  for name in runtime daemon.mjs manifest; do
    [ -f "$active/$name" ]
    [ ! -L "$active/$name" ]
    [ "$(stat -c %u "$active/$name")" = "$expected_uid" ]
  done
  mv -T -- "$active" "$previous"
  sync -f "$(dirname "$active")"
fi
`

const PROMOTE_ACTIVE_GENERATION = `
set -eu
stage=$1
active=$2
expected_uid=$3
[ ! -e "$active" ]
[ ! -L "$active" ]
[ -d "$stage" ]
[ ! -L "$stage" ]
[ "$(stat -c %u "$stage")" = "$expected_uid" ]
[ "$(find "$stage" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 3 ]
[ -f "$stage/runtime" ]
[ ! -L "$stage/runtime" ]
[ "$(stat -c %u "$stage/runtime")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/runtime")" = 700 ]
[ "$(stat -c %s "$stage/runtime")" = "$4" ]
[ -f "$stage/daemon.mjs" ]
[ ! -L "$stage/daemon.mjs" ]
[ "$(stat -c %u "$stage/daemon.mjs")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/daemon.mjs")" = 600 ]
[ "$(stat -c %s "$stage/daemon.mjs")" = "$5" ]
[ -f "$stage/manifest" ]
[ ! -L "$stage/manifest" ]
[ "$(stat -c %u "$stage/manifest")" = "$expected_uid" ]
[ "$(stat -c %a "$stage/manifest")" = 600 ]
[ "$(stat -c %s "$stage/manifest")" = 145 ]
runtime=$(sha256sum "$stage/runtime"); runtime=\${runtime%% *}
bundle=$(sha256sum "$stage/daemon.mjs"); bundle=\${bundle%% *}
[ "$(cat "$stage/manifest")" = "runtime $runtime\ndaemon $bundle" ]
mv -T -- "$stage" "$active"
sync -f "$(dirname "$active")"
`

const CLEAN_ACTIVE_PREVIOUS = `
set -eu
previous=$1
expected_uid=$2
if [ ! -e "$previous" ] && [ ! -L "$previous" ]; then exit 0; fi
[ -d "$previous" ]
[ ! -L "$previous" ]
[ "$(stat -c %u "$previous")" = "$expected_uid" ]
[ "$(find "$previous" -mindepth 1 -maxdepth 1 -printf . | wc -c)" = 3 ]
for name in runtime daemon.mjs manifest; do
  [ -f "$previous/$name" ]
  [ ! -L "$previous/$name" ]
  [ "$(stat -c %u "$previous/$name")" = "$expected_uid" ]
done
rm -f -- "$previous/runtime" "$previous/daemon.mjs" "$previous/manifest"
rmdir -- "$previous"
sync -f "$(dirname "$previous")"
`

const START_DAEMON = `
set -eu
(
  exec 9>&-
  exec nohup "$@" </dev/null >/dev/null 2>&1
) &
printf '%s\n' "$!"
`

const RETIRE_FAILED_DAEMON_START = `
set -eu
pid=$1
expected_uid=$2
proc_root=$3
signal_command=$4
daemon_argc=$5
shift 5
case $daemon_argc in ''|*[!0-9]*) exit 1 ;; esac
[ "$daemon_argc" -gt 0 ]
[ "$#" -gt "$daemon_argc" ]
runtime=$1
launcher_executable=$(
  shift "$daemon_argc"
  readlink -f "$1"
)
[ -n "$launcher_executable" ]
printf '%s\n' "$pid" | grep -Eq '^[1-9][0-9]{0,9}$'
daemon_cmdline_matches() {
  remaining=$daemon_argc
  (
    while [ "$remaining" -gt 0 ]; do
      printf '%s\\0' "$1"
      shift
      remaining=$((remaining - 1))
    done
  ) | cmp -s - "$proc_root/$pid/cmdline"
}
launcher_cmdline_matches() {
  shift "$daemon_argc"
  printf '%s\\0' "$@" | cmp -s - "$proc_root/$pid/cmdline"
}
process_is_exact() {
  [ -r "$proc_root/$pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$pid/status")" = "$expected_uid" ] || return 1
  executable=$(readlink "$proc_root/$pid/exe")
  if [ "$executable" = "$runtime" ] &&
     daemon_cmdline_matches "$@"; then
    return 0
  fi
  [ "$executable" = "$launcher_executable" ] || return 1
  launcher_cmdline_matches "$@"
}
if ! process_is_exact "$@"; then
  [ ! -r "$proc_root/$pid/status" ]
  exit 0
fi
"$signal_command" -TERM "$pid"
attempt=0
while process_is_exact "$@" && [ "$attempt" -lt 30 ]; do
  sleep 0.1
  attempt=$((attempt + 1))
done
if process_is_exact "$@"; then
  "$signal_command" -KILL "$pid"
  attempt=0
  while process_is_exact "$@" && [ "$attempt" -lt 10 ]; do
    sleep 0.1
    attempt=$((attempt + 1))
  done
  if process_is_exact "$@"; then exit 1; fi
fi
`

/* The lock is accepted only in the exact compact shape the daemon writes. Its
 * uid, active pair, Linux executable, and complete argv must still agree. A
 * stale/reused pid therefore cannot turn replacement into a signal to another
 * same-user Bun process. */
const RETIRE_DAEMON = `
set -eu
[ -f "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$2" ]
[ "$(stat -c %a "$1")" = 600 ]
[ "$(stat -c %s "$1")" -le 128 ]
daemon_lock=$1
expected_uid=$2
proc_root=$3
signal_command=$4
shift 4
[ "$#" -gt 1 ]
runtime=$1
bundle=$2
pair=$(sed -n 's/^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$/\\1 \\2/p' "$daemon_lock")
[ -n "$pair" ]
set -- $pair "$@"
pid=$1
lock_uid=$2
shift 2
[ "$lock_uid" = "$expected_uid" ]
[ -f "$runtime" ]
[ ! -L "$runtime" ]
[ "$(stat -c %u "$runtime")" = "$expected_uid" ]
[ -f "$bundle" ]
[ ! -L "$bundle" ]
[ "$(stat -c %u "$bundle")" = "$expected_uid" ]
process_is_exact() {
  candidate_runtime=$1
  [ -r "$proc_root/$pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$pid/status")" = "$expected_uid" ] || return 1
  [ "$(readlink "$proc_root/$pid/exe")" = "$candidate_runtime" ] || return 1
  printf '%s\\0' "$@" | cmp -s - "$proc_root/$pid/cmdline"
}
process_is_exact "$@"
"$signal_command" -TERM "$pid"
attempt=0
while process_is_exact "$@" && [ "$attempt" -lt 30 ]; do
  sleep 0.1
  attempt=$((attempt + 1))
done
if process_is_exact "$@"; then
  "$signal_command" -KILL "$pid"
  attempt=0
  while process_is_exact "$@" && [ "$attempt" -lt 10 ]; do
    sleep 0.1
    attempt=$((attempt + 1))
  done
  if process_is_exact "$@"; then exit 1; fi
fi
`

/* Recovery may find the active files absent or structurally incomplete while
 * their daemon still owns the socket. The private lock plus uid, executable
 * pathname (including Linux's deleted marker), and complete argv still form
 * an exact process identity, so this path can retire it without trusting the
 * damaged files. */
const RETIRE_DAEMON_FOR_RECOVERY = `
set -eu
[ -f "$1" ]
[ ! -L "$1" ]
[ "$(stat -c %u "$1")" = "$2" ]
[ "$(stat -c %a "$1")" = 600 ]
[ "$(stat -c %s "$1")" -le 128 ]
daemon_lock=$1
expected_uid=$2
proc_root=$3
signal_command=$4
shift 4
[ "$#" -gt 1 ]
pair=$(sed -n 's/^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$/\\1 \\2/p' "$daemon_lock")
[ -n "$pair" ]
set -- $pair "$@"
pid=$1
lock_uid=$2
shift 2
[ "$lock_uid" = "$expected_uid" ]
process_is_exact() {
  candidate_runtime=$1
  [ -r "$proc_root/$pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$pid/status")" = "$expected_uid" ] || return 1
  executable=$(readlink "$proc_root/$pid/exe") || return 1
  if [ "$executable" != "$candidate_runtime" ] && [ "$executable" != "$candidate_runtime (deleted)" ]; then
    return 1
  fi
  printf '%s\\0' "$@" | cmp -s - "$proc_root/$pid/cmdline"
}
process_is_exact "$@"
"$signal_command" -TERM "$pid"
attempt=0
while process_is_exact "$@" && [ "$attempt" -lt 30 ]; do
  sleep 0.1
  attempt=$((attempt + 1))
done
if process_is_exact "$@"; then
  "$signal_command" -KILL "$pid"
  attempt=0
  while process_is_exact "$@" && [ "$attempt" -lt 10 ]; do
    sleep 0.1
    attempt=$((attempt + 1))
  done
  if process_is_exact "$@"; then exit 1; fi
fi
`

/* A failed health probe does not make a socket ours. Under the exact live
 * provision lock, accept only Tend's private owner-held root, socket and pid
 * record, and unlink only when that recorded process no longer exists. */
const RECOVER_ORPHAN_SOCKET = `
set -eu
root=$1
socket=$2
daemon_lock=$3
expected_uid=$4
transaction_lock=$5
token=$6
holder=$7
gate=$8
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$expected_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
${ASSERT_EXACT_TRANSACTION_GATE}
[ -f "$transaction_lock" ]
[ ! -L "$transaction_lock" ]
[ "$(stat -c %u "$transaction_lock")" = "$expected_uid" ]
[ "$(stat -c %a "$transaction_lock")" = 600 ]
[ "$(stat -c %s "$transaction_lock")" -le 128 ]
transaction_line=$(cat "$transaction_lock")
set -- $transaction_line
[ "$#" = 3 ]
[ "$1" = "$token" ]
holder_pid=$2
printf '%s\n' "$holder_pid" | grep -Eq '^[1-9][0-9]{0,9}$'
[ "$3" = "$expected_uid" ]
candidate="$root/provision.owner-$token"
[ -f "$candidate" ]
[ ! -L "$candidate" ]
[ "$candidate" -ef "$transaction_lock" ]
[ -r "/proc/$holder_pid/status" ]
[ "$(awk '/^Uid:/{print $2}' "/proc/$holder_pid/status")" = "$expected_uid" ]
printf '%s\\0' sh -c "$holder" tend-lock-holder "$root" "$transaction_lock" "$expected_uid" "$token" "$gate" | cmp -s - "/proc/$holder_pid/cmdline"
[ -S "$socket" ]
[ ! -L "$socket" ]
[ "$(stat -c %u "$socket")" = "$expected_uid" ]
[ "$(stat -c %h "$socket")" = 1 ]
[ -f "$daemon_lock" ]
[ ! -L "$daemon_lock" ]
[ "$(stat -c %u "$daemon_lock")" = "$expected_uid" ]
[ "$(stat -c %h "$daemon_lock")" = 1 ]
[ "$(stat -c %a "$daemon_lock")" = 600 ]
[ "$(stat -c %s "$daemon_lock")" -le 128 ]
pair=$(sed -n 's/^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$/\\1 \\2/p' "$daemon_lock")
[ -n "$pair" ]
set -- $pair
[ "$#" = 2 ]
pid=$1
[ "$2" = "$expected_uid" ]
[ ! -e "/proc/$pid" ]
rm -f -- "$socket" "$daemon_lock"
sync -f "$root"
`

const unavailable = (machineId: string): Error =>
  new MachineUnavailable({ machineId })

/* Heavy remote work needs more than the control-command budget: an upload
   may crawl over a slow link, and a hash or gunzip reads the artifact from
   the remote's disk. The floors assume pessimistic throughput, not the
   happy path — an aborted mid-upload deploy would otherwise retry into the
   same deadline forever. */
const UPLOAD_TIMEOUT_MS_PER_MIB = 2_000 // ≥ 512 KiB/s sustained
const uploadTimeoutMs = (bytes: number): number =>
  60_000 + Math.ceil((bytes / (1024 * 1024)) * UPLOAD_TIMEOUT_MS_PER_MIB)
const REMOTE_HASH_TIMEOUT_MS = 120_000 // sha256 over ≤256 MiB, loaded disk
const REMOTE_INSTALL_TIMEOUT_MS = 300_000 // gunzip + double hash + writes

const isTransientUnavailable = (machineId: string, error: unknown): boolean =>
  isMachineUnavailable(error, machineId)

const throwFailures = (
  failures: readonly unknown[],
  fallbackMessage: string,
): never => {
  if (failures.length === 1) throw failures[0]
  const first = failures[0]
  throw new AggregateError(
    failures,
    first instanceof Error ? first.message : fallbackMessage,
  )
}

const unsupported = (machineId: string): Error =>
  new Error(unsupportedMachineMessage(machineId))

const exactLine = (value: string, expected: RegExp): string | undefined => {
  if (value.length > 256 || /[\u0000\r\u007f]/.test(value)) return undefined
  const line = value.endsWith("\n") ? value.slice(0, -1) : value
  return expected.test(line) ? line : undefined
}

type RemoteDaemonIdentity = Readonly<{
  buildId: string
  artifactGeneration?: ArtifactGeneration
}>

const healthIdentity = (
  result: SshCommandResult,
): RemoteDaemonIdentity | undefined => {
  if (result.exitCode !== 0 || result.stdout.length > 16_384) return undefined
  try {
    const value: unknown = JSON.parse(result.stdout)
    if (!isRecord(value)) return undefined
    const carriesGeneration = Object.prototype.hasOwnProperty.call(
      value,
      "artifactGeneration",
    )
    const artifactGeneration = carriesGeneration
      ? decodeArtifactGeneration(value.artifactGeneration)
      : undefined
    if (
      !hasExactKeys(value, [
        "protocolVersion",
        "daemonInstanceId",
        "buildId",
        ...(carriesGeneration ? ["artifactGeneration"] : []),
        "status",
      ]) ||
      value.protocolVersion !== 1 ||
      typeof value.daemonInstanceId !== "string" ||
      value.daemonInstanceId.length === 0 ||
      value.daemonInstanceId.length > 128 ||
      value.daemonInstanceId.trim() !== value.daemonInstanceId ||
      !isBuildIdentity(value.buildId) ||
      (carriesGeneration && artifactGeneration === undefined) ||
      value.status !== "ready"
    ) {
      return undefined
    }
    return {
      buildId: value.buildId,
      ...(artifactGeneration === undefined ? {} : { artifactGeneration }),
    }
  } catch {
    return undefined
  }
}

const healthCommand = (socketPath: string): readonly string[] => [
  "curl",
  "--silent",
  "--show-error",
  "--max-time",
  "1",
  "--unix-socket",
  socketPath,
  "http://localhost/v1/health",
]

export const createRemoteDaemonProvisioner = (options: {
  readonly connection: SshConnection
  readonly buildId: string
  readonly bunVersion: string
  readonly localSocketPath: string
  /** A private `/tmp/tend-*` root may be supplied by a bounded smoke or an
   *  isolated embedding. Normal product provisioning derives its uid root. */
  readonly remoteRoot?: string
  readonly readArtifactDescriptor: () => Promise<LinuxArtifactDescriptor>
  readonly readRuntimeArchive: () => Promise<Uint8Array<ArrayBuffer>>
  readonly readDaemonBundle: () => Promise<Uint8Array<ArrayBuffer>>
  readonly sleep?: (milliseconds: number) => Promise<void>
}): RemoteDaemonProvisioner => {
  const sleep = options.sleep ?? Bun.sleep
  let deploying: Promise<RemoteDaemonChannel> | undefined
  let deploymentDrain: Promise<RemoteDaemonChannel> | undefined
  let stopping: Promise<void> | undefined
  let stopped = false
  let retainedMaintenanceFailure: unknown
  const lifetimeAbort = new AbortController()
  const stoppedCancellation = new StoppedCancellation()
  const raceLifetimeFirstOutcome = async <T>(
    operation: () => Promise<T>,
  ): Promise<T> => {
    if (lifetimeAbort.signal.aborted) throw stoppedCancellation
    let stopWait!: () => void
    const stoppedOperation = new Promise<never>((_resolve, reject) => {
      stopWait = () => reject(stoppedCancellation)
      lifetimeAbort.signal.addEventListener("abort", stopWait, { once: true })
    })
    try {
      return await Promise.race([operation(), stoppedOperation])
    } finally {
      lifetimeAbort.signal.removeEventListener("abort", stopWait)
    }
  }
  const raceLifetime = async <T>(operation: () => Promise<T>): Promise<T> => {
    const value = await raceLifetimeFirstOutcome(operation)
    if (lifetimeAbort.signal.aborted) throw stoppedCancellation
    return value
  }
  let desiredArtifactReading:
    | Promise<{
        readonly descriptor: LinuxArtifactDescriptor
        readonly generation: ArtifactGeneration
      }>
    | undefined

  if (
    !isBuildIdentity(options.buildId) ||
    !/^[0-9][A-Za-z0-9._+-]{0,31}$/.test(options.bunVersion)
  ) {
    throw unavailable(options.connection.id)
  }

  const custodyRunRemote: SshConnection["runRemote"] = (argv, runOptions) =>
    options.connection.runRemote(argv, runOptions)
  const directRunRemote: SshConnection["runRemote"] = async (
    argv,
    runOptions,
  ) =>
    raceLifetime(() => {
      const signal =
        runOptions?.signal === undefined
          ? lifetimeAbort.signal
          : AbortSignal.any([runOptions.signal, lifetimeAbort.signal])
      return custodyRunRemote(argv, { ...runOptions, signal })
    })
  let runRemote = directRunRemote

  const readDesiredArtifact = () =>
    (desiredArtifactReading ??= Promise.resolve()
      .then(() => options.readArtifactDescriptor())
      .then((descriptor) => ({
        descriptor,
        generation: deriveArtifactGeneration(
          descriptor.runtime.sha256,
          descriptor.daemonBundle.sha256,
        ),
      }))
      .catch(() => {
        throw unavailable(options.connection.id)
      }))

  const requireSuccess = async (
    argv: readonly string[],
    runOptions?: Parameters<SshConnection["runRemote"]>[1],
  ): Promise<void> => {
    const answer = await runRemote(argv, runOptions)
    if (answer.exitCode !== 0) throw unavailable(options.connection.id)
  }

  const preparedDirectoryState = async (
    path: string,
    remoteUid: string,
  ): Promise<"missing" | "present"> => {
    const answer = await runRemote([
      "sh",
      "-c",
      INSPECT_PREPARED_DIRECTORY,
      "tend-root-inspect",
      path,
      remoteUid,
    ])
    if (answer.exitCode === 0) return "present"
    if (answer.exitCode === 2) return "missing"
    throw unavailable(options.connection.id)
  }

  const transactionGateState = async (
    gatePath: string,
    remoteUid: string,
  ): Promise<"missing" | "present"> => {
    const answer = await directRunRemote([
      "sh",
      "-c",
      INSPECT_TRANSACTION_GATE,
      "tend-gate-inspect",
      gatePath,
      remoteUid,
    ])
    if (answer.exitCode === 0) return "present"
    if (answer.exitCode === 2) return "missing"
    throw unavailable(options.connection.id)
  }

  const probe = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    lockToken: string,
    beforeRecoveryMutation: () => Promise<void>,
  ): Promise<"missing" | "matching" | "mismatch"> => {
    const answer = await runRemote(healthCommand(plan.socket.path))
    if (answer.exitCode === 0) {
      const identity = healthIdentity(answer)
      if (identity === undefined) throw unavailable(options.connection.id)
      const desired = await readDesiredArtifact()
      return identity.buildId === options.buildId &&
        identity.artifactGeneration === desired.generation
        ? "matching"
        : "mismatch"
    }
    const socket = await runRemote(["test", "-S", plan.socket.path])
    if (socket.exitCode === 1) return "missing"
    if (socket.exitCode === 0) {
      await beforeRecoveryMutation()
      const recovered = await runRemote([
        "sh",
        "-c",
        RECOVER_ORPHAN_SOCKET,
        "tend-socket-recover",
        plan.root,
        plan.socket.path,
        plan.socket.lockPath,
        remoteUid,
        plan.provision.lockPath,
        lockToken,
        HOLD_TRANSACTION_LOCK,
        plan.provision.gatePath,
      ])
      if (recovered.exitCode === 0) return "missing"
    }
    throw unavailable(options.connection.id)
  }

  const awaitStarted = async (socketPath: string): Promise<void> => {
    const backoff = startPollBackoff()
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const answer = await runRemote(healthCommand(socketPath))
      if (answer.exitCode === 0) {
        const identity = healthIdentity(answer)
        const desired = await readDesiredArtifact()
        if (
          identity?.buildId === options.buildId &&
          identity.artifactGeneration === desired.generation
        ) {
          return
        }
        throw unavailable(options.connection.id)
      }
      await sleep(backoff.next())
    }
    throw unavailable(options.connection.id)
  }

  const digest = (bytes: Uint8Array<ArrayBuffer>): string =>
    new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

  const artifactState = async (
    script: string,
    argv: readonly string[],
  ): Promise<"missing" | "present"> => {
    const answer = await runRemote(
      [
        "sh",
        "-c",
        script,
        "tend-artifact-state",
        ...argv,
      ],
      /* The state check hashes the artifact on the remote's disk. */
      { timeoutMs: REMOTE_HASH_TIMEOUT_MS },
    )
    if (answer.exitCode === 0) return "present"
    if (answer.exitCode === 2) return "missing"
    throw unavailable(options.connection.id)
  }

  const cleanStage = async (stagePath: string): Promise<void> => {
    await runRemote([
      "sh",
      "-c",
      CLEAN_ARTIFACT_STAGE,
      "tend-clean-artifact",
      stagePath,
    ]).catch(() => undefined)
  }

  const recoverTransactionState = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
  ): Promise<"valid" | "invalid" | "missing"> => {
    const answer = await runRemote([
      "sh",
      "-c",
      RECOVER_TRANSACTION_STATE,
      "tend-recover",
      plan.root,
      remoteUid,
      HOLD_TRANSACTION_LOCK,
      plan.provision.gatePath,
    ])
    const state =
      answer.exitCode === 0
        ? exactLine(answer.stdout, /^(valid|invalid|missing)$/)
        : undefined
    if (state !== "valid" && state !== "invalid" && state !== "missing") {
      throw unavailable(options.connection.id)
    }
    return state
  }

  const recoveryWouldMutate = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
  ): Promise<boolean> => {
    const answer = await runRemote([
      "sh",
      "-c",
      RECOVERY_MUTATION_CHECK,
      "tend-recovery-mutation-check",
      plan.root,
      plan.provision.lockPath,
      plan.provision.gatePath,
      remoteUid,
    ])
    if (answer.exitCode === 0) return false
    if (answer.exitCode === 2) return true
    throw unavailable(options.connection.id)
  }

  const stageSuffix = (): string =>
    crypto.randomUUID().replaceAll("-", "").slice(0, 16)

  const generationSuffix = (): string =>
    `${Date.now().toString(16).padStart(12, "0")}${stageSuffix().slice(0, 4)}`

  const stopHolder = createSshProcessRetirer(sleep)
  const transactionLockPublicationPolls = 50
  const transactionLockPublicationIntervalMs = 20

  type TransactionLockState = "mine" | "busy" | "stale" | "missing"

  const inspectTransactionLock = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
    execute: SshConnection["runRemote"] = directRunRemote,
  ): Promise<TransactionLockState> => {
    const answer = await execute([
      "sh",
      "-c",
      INSPECT_TRANSACTION_LOCK,
      "tend-lock-inspect",
      plan.root,
      plan.provision.lockPath,
      remoteUid,
      token,
      HOLD_TRANSACTION_LOCK,
      plan.provision.gatePath,
    ])
    const state =
      answer.exitCode === 0
        ? exactLine(answer.stdout, /^(mine|busy|stale|missing)$/)
        : undefined
    if (
      state !== "mine" &&
      state !== "busy" &&
      state !== "stale" &&
      state !== "missing"
    ) {
      throw unavailable(options.connection.id)
    }
    return state
  }

  const transactionHolderIsPresent = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
    execute: SshConnection["runRemote"] = directRunRemote,
  ): Promise<boolean> => {
    const answer = await execute([
      "sh",
      "-c",
      INSPECT_TRANSACTION_HOLDER,
      "tend-lock-holder-inspect",
      plan.root,
      plan.provision.lockPath,
      remoteUid,
      token,
      HOLD_TRANSACTION_LOCK,
      "/proc",
      plan.provision.gatePath,
    ])
    const state =
      answer.exitCode === 0
        ? exactLine(answer.stdout, /^(present|missing)$/)
        : undefined
    if (state !== "present" && state !== "missing") {
      throw unavailable(options.connection.id)
    }
    return state === "present"
  }

  const recoverStaleTransactionLock = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    execute: SshConnection["runRemote"] = directRunRemote,
  ): Promise<boolean> => {
    const recovered = await execute([
      "sh",
      "-c",
      RECOVER_STALE_LOCK,
      "tend-lock-recover",
      plan.root,
      plan.provision.lockPath,
      remoteUid,
      HOLD_TRANSACTION_LOCK,
      plan.provision.gatePath,
    ])
    return recovered.exitCode === 0
  }

  const acquireTransactionLock = async (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
  ): Promise<SshCustodyProcess> => {
    const lockPath = plan.provision.lockPath
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (lifetimeAbort.signal.aborted) throw stoppedCancellation
      /* A success-first spawn transfers exact holder custody here even if stop
         fires before this continuation. The first stopped inspection below
         then drives the normal exact release path. */
      const holder = await raceLifetimeFirstOutcome(() =>
        options.connection.spawnRemote([
          "sh",
          "-c",
          HOLD_TRANSACTION_LOCK,
          "tend-lock-holder",
          plan.root,
          lockPath,
          remoteUid,
          token,
          plan.provision.gatePath,
        ]),
      )
      let retryAfter: number | undefined
      let acquisitionFailure: { readonly error: unknown } | undefined
      /* Cache hygiene stays under the transaction lock but cannot revoke a
         separately proved active daemon. Retain its failure for a later real
         deployment failure while still allowing exact adoption and grant. */
      try {
        for (let poll = 0; poll < transactionLockPublicationPolls; poll += 1) {
          const standing = await inspectTransactionLock(plan, remoteUid, token)
          if (standing === "mine") {
            return holder
          }
          if (standing === "stale") {
            if (!(await recoverStaleTransactionLock(plan, remoteUid))) {
              throw unavailable(options.connection.id)
            }
            retryAfter = 0
            break
          }
          if (standing === "busy") {
            retryAfter = 100
            break
          }
          await sleep(transactionLockPublicationIntervalMs)
        }
      } catch (error) {
        acquisitionFailure = { error }
      }
      try {
        /* Local SSH exit does not prove that its remote holder never
           published. Require a complete post-retirement missing window. */
        await releaseTransactionLock(
          plan,
          remoteUid,
          token,
          holder,
          transactionLockPublicationPolls,
        )
      } catch (releaseFailure) {
        if (acquisitionFailure !== undefined) {
          if (isStoppedCancellation(acquisitionFailure.error)) {
            throw releaseFailure
          }
          throwFailures(
            [acquisitionFailure.error, releaseFailure],
            "Remote lock release failed.",
          )
        }
        throw releaseFailure
      }
      if (acquisitionFailure !== undefined) throw acquisitionFailure.error
      if (retryAfter === undefined) {
        throw unavailable(options.connection.id)
      }
      if (retryAfter > 0) await sleep(retryAfter)
    }
    throw unavailable(options.connection.id)
  }

  async function releaseTransactionLock(
    plan: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
    holder: SshCustodyProcess,
    missingGracePolls = 0,
  ): Promise<void> {
    const failures: unknown[] = []
    const inspectForRelease = async (): Promise<
      TransactionLockState | undefined
    > => {
      try {
        return await inspectTransactionLock(
          plan,
          remoteUid,
          token,
          custodyRunRemote,
        )
      } catch (error) {
        failures.push(error)
        return undefined
      }
    }
    const holderIsPresentForRelease = async (): Promise<
      boolean | undefined
    > => {
      try {
        return await transactionHolderIsPresent(
          plan,
          remoteUid,
          token,
          custodyRunRemote,
        )
      } catch (error) {
        failures.push(error)
        return undefined
      }
    }
    try {
      holder.releaseStdin()
    } catch (error) {
      failures.push(error)
    }
    let gracefulExitSettled = false
    const gracefulExit = holder.exited.then(
      () => {
        gracefulExitSettled = true
      },
      () => {
        gracefulExitSettled = true
      },
    )
    await Promise.resolve()
    if (!gracefulExitSettled) {
      await Promise.race([
        gracefulExit,
        sleep(
          transactionLockPublicationPolls *
            transactionLockPublicationIntervalMs,
        ),
      ])
    }

    let standing = await inspectForRelease()
    let exactHolderPresent = false
    for (
      let poll = 0;
      standing !== undefined &&
      standing !== "mine" &&
      poll < missingGracePolls;
      poll += 1
    ) {
      await sleep(transactionLockPublicationIntervalMs)
      standing = await inspectForRelease()
      const present = await holderIsPresentForRelease()
      if (present === undefined) {
        standing = undefined
        break
      }
      exactHolderPresent = present
    }

    if (standing !== "mine" && exactHolderPresent) {
      failures.push(unavailable(options.connection.id))
    }

    if (standing === "mine") {
      try {
        /* A non-zero exact stop can be a benign race with a successor. The
           final inspection is the release proof; transport loss is not. */
        await custodyRunRemote([
          "sh",
          "-c",
          STOP_TRANSACTION_LOCK,
          "tend-lock-stop",
          plan.root,
          plan.provision.lockPath,
          remoteUid,
          token,
          HOLD_TRANSACTION_LOCK,
          "/proc",
          "kill",
          plan.provision.gatePath,
        ])
      } catch (error) {
        failures.push(error)
      }
      standing = await inspectForRelease()
    }

    if (standing === "stale") {
      try {
        if (!(await recoverStaleTransactionLock(plan, remoteUid, custodyRunRemote))) {
          failures.push(unavailable(options.connection.id))
        }
      } catch (error) {
        failures.push(error)
      }
    } else if (standing === "mine") {
      failures.push(unavailable(options.connection.id))
    }
    try {
      await stopHolder(holder)
    } catch (error) {
      failures.push(error)
    }
    if (failures.length > 0) {
      throwFailures(failures, "Remote lock release failed.")
    }
  }

  const convergeDeployment = async (): Promise<RemoteDaemonChannel> => {
    let artifactProof:
      | Promise<{
          readonly runtimeArchive: Uint8Array<ArrayBuffer>
          readonly daemonBundle: Uint8Array<ArrayBuffer>
          readonly runtimeArchiveDigest: string
          readonly runtimeArchiveBytes: number
          readonly runtimeDigest: string
          readonly runtimeBytes: number
          readonly bundleDigest: string
          readonly bundleBytes: number
        }>
      | undefined
    const validateLocalArtifacts = () => {
      if (artifactProof !== undefined) return artifactProof
      artifactProof = (async () => {
        try {
          const [desired, runtimeArchive, daemonBundle] = await Promise.all([
            readDesiredArtifact(),
            options.readRuntimeArchive(),
            options.readDaemonBundle(),
          ])
          const descriptor = desired.descriptor
          if (
            runtimeArchive.byteLength !== descriptor.runtimeArchive.bytes ||
            digest(runtimeArchive) !== descriptor.runtimeArchive.sha256 ||
            runtimeArchive.byteLength < 2 ||
            runtimeArchive[0] !== 0x1f ||
            runtimeArchive[1] !== 0x8b ||
            daemonBundle.byteLength !== descriptor.daemonBundle.bytes ||
            digest(daemonBundle) !== descriptor.daemonBundle.sha256
          ) {
            throw unavailable(options.connection.id)
          }
          return {
            runtimeArchive,
            daemonBundle,
            runtimeArchiveDigest: descriptor.runtimeArchive.sha256,
            runtimeArchiveBytes: descriptor.runtimeArchive.bytes,
            runtimeDigest: descriptor.runtime.sha256,
            runtimeBytes: descriptor.runtime.bytes,
            bundleDigest: descriptor.daemonBundle.sha256,
            bundleBytes: descriptor.daemonBundle.bytes,
          }
        } catch {
          throw unavailable(options.connection.id)
        }
      })()
      return artifactProof
    }

    await raceLifetime(() => options.connection.ensureMaster())
    /* Sequential by law: the first deviation refuses the machine, and no
       further command is issued to a target that already failed a check. */
    const system = await directRunRemote(["uname", "-s"])
    if (
      system.exitCode !== 0 ||
      exactLine(system.stdout, /^Linux$/) === undefined
    ) {
      throw unsupported(options.connection.id)
    }
    const architecture = await directRunRemote(["uname", "-m"])
    if (
      architecture.exitCode !== 0 ||
      exactLine(architecture.stdout, /^(x86_64|amd64)$/) === undefined
    ) {
      throw unsupported(options.connection.id)
    }
    const uidAnswer = await directRunRemote(["id", "-u"])
    const remoteUid =
      uidAnswer.exitCode === 0
        ? exactLine(uidAnswer.stdout, /^(0|[1-9][0-9]{0,9})$/)
        : undefined
    if (remoteUid === undefined) throw unsupported(options.connection.id)

    const preflight = await directRunRemote([
      "sh",
      "-c",
      PREFLIGHT_TARGET,
      "tend-preflight",
    ])
    if (preflight.exitCode !== 0) throw unsupported(options.connection.id)

    const loginEnvironmentMarker = "tend-user-environment-ready"
    const loginEnvironment = await directRunRemote(
      remoteUserCommand([
        "/bin/sh",
        "-c",
        `printf '%s\\n' ${loginEnvironmentMarker}`,
        "tend-user-environment-probe",
      ]),
    )
    if (
      loginEnvironment.exitCode !== 0 ||
      loginEnvironment.stdout !== `${loginEnvironmentMarker}\n`
    ) {
      throw unsupported(options.connection.id)
    }

    let daemonPlan: RemoteDaemonPlan
    try {
      daemonPlan = createRemoteDaemonPlan({
        remoteUid,
        machineId: options.connection.id,
        ...(options.remoteRoot === undefined
          ? {}
          : { remoteRoot: options.remoteRoot }),
      })
    } catch {
      throw unavailable(options.connection.id)
    }
    const root = daemonPlan.root
    const socketPath = daemonPlan.socket.path
    if ((await preparedDirectoryState(root, remoteUid)) === "missing") {
      await validateLocalArtifacts()
      await requireSuccess([
        "sh",
        "-c",
        PREPARE_DIRECTORY,
        "tend-prepare",
        root,
        remoteUid,
      ])
    }
    const gatePath = daemonPlan.provision.gatePath
    if ((await transactionGateState(gatePath, remoteUid)) === "missing") {
      await validateLocalArtifacts()
      await requireSuccess([
        "sh",
        "-c",
        PREPARE_TRANSACTION_GATE,
        "tend-gate-prepare",
        gatePath,
        remoteUid,
      ])
    }
    const lockToken = crypto.randomUUID().replaceAll("-", "")
    const lockHolder = await acquireTransactionLock(
      daemonPlan,
      remoteUid,
      lockToken,
    )
    let releasingLock = false
    let lockLost = false
    const lockAbort = new AbortController()
    const lockExited = lockHolder.exited.then(
      () => {
        if (!releasingLock) {
          lockLost = true
          lockAbort.abort()
        }
      },
      () => {
        if (!releasingLock) {
          lockLost = true
          lockAbort.abort()
        }
      },
    )
    runRemote = async (argv, runOptions) => {
      if (lockLost) throw unavailable(options.connection.id)
      const signal =
        runOptions?.signal === undefined
          ? lockAbort.signal
          : AbortSignal.any([runOptions.signal, lockAbort.signal])
      const command = directRunRemote(
        wrapProvisionLockCommands({
          locks: [
            {
              root,
              lockPath: daemonPlan.provision.lockPath,
              gatePath,
              uid: remoteUid,
              token: lockToken,
            },
          ],
          holderScript: HOLD_TRANSACTION_LOCK,
          runnerScript: runTransactionCommand,
          argv,
        }),
        { ...runOptions, signal },
      )
      const completed = command.then(
        (answer) => ({ kind: "completed" as const, answer }),
        (error: unknown) => ({ kind: "failed" as const, error }),
      )
      const outcome = await Promise.race([
        completed,
        lockExited.then(() => ({ kind: "lost" as const })),
      ])
      if (outcome.kind === "lost") {
        lockAbort.abort()
        await completed
        throw unavailable(options.connection.id)
      }
      if (outcome.kind === "failed") throw outcome.error
      if (lockLost) throw unavailable(options.connection.id)
      return outcome.answer
    }
    let transactionFailure: { readonly error: unknown } | undefined
    try {
      if (await recoveryWouldMutate(daemonPlan, remoteUid)) {
        await validateLocalArtifacts()
      }
      const activeState = await recoverTransactionState(daemonPlan, remoteUid)
      /* Another reader may have completed the exact build while this one
         waited. Every shared-state decision begins again under the lock. */
      let initial = await probe(
        daemonPlan,
        remoteUid,
        lockToken,
        async () => {
          await validateLocalArtifacts()
        },
      )
      const activePairDamaged = activeState !== "valid"
      if (activePairDamaged && initial !== "missing") {
        await validateLocalArtifacts()
        await requireSuccess([
          "sh",
          "-c",
          RETIRE_DAEMON_FOR_RECOVERY,
          "tend-retire-recovery",
          daemonPlan.socket.lockPath,
          remoteUid,
          "/proc",
          "kill",
          ...daemonPlan.process.argv,
        ])
        initial = "missing"
      }
      if (activeState === "invalid") {
        await validateLocalArtifacts()
        await requireSuccess([
          "sh",
          "-c",
          DISCARD_INVALID_ACTIVE,
          "tend-discard-invalid-active",
          daemonPlan.active.directory,
          remoteUid,
        ])
        if (
          (await recoverTransactionState(daemonPlan, remoteUid)) === "invalid"
        ) {
          throw unavailable(options.connection.id)
        }
      }
      if (initial !== "matching" || activePairDamaged) {
        const artifactRoot = daemonPlan.artifactsPath
        const {
          runtimeArchive,
          daemonBundle,
          runtimeArchiveDigest,
          runtimeArchiveBytes,
          runtimeDigest,
          runtimeBytes,
          bundleDigest,
          bundleBytes,
        } = await validateLocalArtifacts()
        const runtimeDirectory = `${artifactRoot}/bun-${options.bunVersion}-${runtimeDigest}`
        const runtimeArchivePath = `${runtimeDirectory}/runtime.gz`
        const runtimePath = `${runtimeDirectory}/runtime`
        const bundleDirectory = `${artifactRoot}/daemon-${options.buildId}-${bundleDigest}`
        const bundlePath = `${bundleDirectory}/daemon.mjs`

        /* Sequential by law: every command under the transaction lock is
           gated by the previous command's ownership proof, so a holder exit
           aborts before any later remote mutation. Parallel pipelines would
           let a command escape that gate. */
        const runtimeState = await artifactState(ARTIFACT_STATE, [
          runtimeDirectory,
          runtimePath,
          remoteUid,
          runtimeDigest,
          String(runtimeBytes),
          "700",
        ])
        const bundleState = await artifactState(ARTIFACT_STATE, [
          bundleDirectory,
          bundlePath,
          remoteUid,
          bundleDigest,
          String(bundleBytes),
          "600",
        ])
        await requireSuccess([
          "sh",
          "-c",
          PREPARE_DIRECTORY,
          "tend-prepare",
          artifactRoot,
          remoteUid,
        ])
        /* The two artifacts stage into independent directories through the
           one multiplexed connection. */
        const stageRuntime = async (): Promise<void> => {
          if (runtimeState !== "missing") return
          const stage = `${runtimeDirectory}.incoming-${stageSuffix()}`
          try {
            await requireSuccess([
              "sh",
              "-c",
              MAKE_ARTIFACT_STAGE,
              "tend-stage-runtime",
              stage,
              remoteUid,
            ])
            const uploaded = await runRemote(
              [
                "sh",
                "-c",
                UPLOAD_FILE,
                "tend-upload-runtime",
                `${stage}/runtime.gz`,
              ],
              {
                stdin: runtimeArchive,
                timeoutMs: uploadTimeoutMs(runtimeArchiveBytes),
              },
            )
            if (uploaded.exitCode !== 0)
              throw unavailable(options.connection.id)
            await requireSuccess(
              [
                "sh",
                "-c",
                INSTALL_RUNTIME,
                "tend-install-runtime",
                stage,
                `${stage}/runtime.gz`,
                `${stage}/runtime`,
                remoteUid,
                runtimeArchiveDigest,
                runtimeDigest,
                String(runtimeArchiveBytes),
                String(runtimeBytes),
                runtimeDirectory,
              ],
              /* The install gunzips and double-hashes the artifact. */
              { timeoutMs: REMOTE_INSTALL_TIMEOUT_MS },
            )
          } catch (error) {
            await cleanStage(stage)
            throw error
          }
        }

        const stageBundle = async (): Promise<void> => {
          if (bundleState !== "missing") return
          const stage = `${bundleDirectory}.incoming-${stageSuffix()}`
          try {
            await requireSuccess([
              "sh",
              "-c",
              MAKE_ARTIFACT_STAGE,
              "tend-stage-bundle",
              stage,
              remoteUid,
            ])
            const uploaded = await runRemote(
              [
                "sh",
                "-c",
                UPLOAD_FILE,
                "tend-upload-bundle",
                `${stage}/daemon.mjs`,
              ],
              {
                stdin: daemonBundle,
                timeoutMs: uploadTimeoutMs(bundleBytes),
              },
            )
            if (uploaded.exitCode !== 0)
              throw unavailable(options.connection.id)
            await requireSuccess([
              "sh",
              "-c",
              INSTALL_BUNDLE,
              "tend-install-bundle",
              stage,
              `${stage}/daemon.mjs`,
              remoteUid,
              bundleDigest,
              String(bundleBytes),
              bundleDirectory,
            ])
          } catch (error) {
            await cleanStage(stage)
            throw error
          }
        }

        /* Sequential by the same law: each command's ownership proof gates
           the next, so the two artifacts stage one after the other. */
        await stageRuntime()
        await stageBundle()

        const activeDirectory = daemonPlan.active.directory
        const activeRuntimePath = daemonPlan.active.runtimePath
        const activeBundlePath = daemonPlan.active.bundlePath
        const activeManifestPath = daemonPlan.active.manifestPath
        if (initial === "mismatch") {
          await requireSuccess([
            "sh",
            "-c",
            RETIRE_DAEMON,
            "tend-retire",
            daemonPlan.socket.lockPath,
            remoteUid,
            "/proc",
            "kill",
            ...daemonPlan.process.argv,
          ])
        }
        const activeStage = `${root}/active.incoming-${generationSuffix()}`
        const previousActive = `${root}/active.previous-${generationSuffix()}`
        await runActivePairTransaction({
          prepareGeneration: () =>
            requireSuccess([
              "sh",
              "-c",
              PREPARE_ACTIVE_GENERATION,
              "tend-active-prepare",
              runtimePath,
              bundlePath,
              activeStage,
              remoteUid,
            ]),
          writeManifestTemporary: () =>
            requireSuccess([
              "sh",
              "-c",
              WRITE_ACTIVE_MANIFEST_TEMP,
              "tend-active-manifest-write",
              activeStage,
              remoteUid,
              runtimeDigest,
              bundleDigest,
            ]),
          publishManifest: () =>
            requireSuccess([
              "sh",
              "-c",
              PUBLISH_ACTIVE_MANIFEST,
              "tend-active-manifest-publish",
              activeStage,
              remoteUid,
            ]),
          moveActiveToPrevious: () =>
            requireSuccess([
              "sh",
              "-c",
              MOVE_ACTIVE_TO_PREVIOUS,
              "tend-active-move-previous",
              activeDirectory,
              previousActive,
              remoteUid,
            ]),
          promoteGeneration: () =>
            requireSuccess([
              "sh",
              "-c",
              PROMOTE_ACTIVE_GENERATION,
              "tend-active-promote",
              activeStage,
              activeDirectory,
              remoteUid,
              String(runtimeBytes),
              String(bundleBytes),
            ]),
          cleanPrevious: () =>
            requireSuccess([
              "sh",
              "-c",
              CLEAN_ACTIVE_PREVIOUS,
              "tend-active-clean-previous",
              previousActive,
              remoteUid,
            ]),
        })
        const started = await runRemote([
          "sh",
          "-c",
          START_DAEMON,
          "tend-start",
          ...daemonPlan.process.launcherArgv,
        ])
        const launcherPid =
          started.exitCode === 0 && /^[1-9][0-9]{0,9}\n$/.test(started.stdout)
            ? started.stdout.slice(0, -1)
            : undefined
        if (launcherPid === undefined) throw unavailable(options.connection.id)
        try {
          await awaitStarted(socketPath)
        } catch (healthFailure) {
          const failures: unknown[] = [healthFailure]
          try {
            await requireSuccess([
              "sh",
              "-c",
              RETIRE_FAILED_DAEMON_START,
              "tend-start-retire",
              launcherPid,
              remoteUid,
              "/proc",
              "kill",
              String(daemonPlan.process.argv.length),
              ...daemonPlan.process.argv,
              ...daemonPlan.process.launcherArgv,
            ])
          } catch (error) {
            failures.push(error)
          }
          throwFailures(
            failures,
            "The remote Tend daemon did not become ready.",
          )
        }
      }
      try {
        await requireSuccess([
          "sh",
          "-c",
          GC_ARTIFACT_CACHE,
          "tend-gc",
          root,
          remoteUid,
          daemonPlan.active.directory,
        ])
        retainedMaintenanceFailure = undefined
      } catch (error) {
        if (isStoppedCancellation(error)) throw error
        /* The failure stays retained for the next deploy's report, but the
           real cause is named here, now — not attributed later to a deploy
           that actually succeeded. */
        console.error(
          `[tend] remote artifact maintenance failed on "${options.connection.id}" ` +
            `(the next deploy will report it):`,
          error instanceof Error ? error.message : error,
        )
        retainedMaintenanceFailure = error
      }
    } catch (error) {
      transactionFailure = { error }
    }
    releasingLock = true
    runRemote = directRunRemote
    let releaseFailure: { readonly error: unknown } | undefined
    try {
      await releaseTransactionLock(
        daemonPlan,
        remoteUid,
        lockToken,
        lockHolder,
      )
    } catch (error) {
      releaseFailure = { error }
    }
    const stoppedDuringTransaction = isStoppedCancellation(
      transactionFailure?.error,
    )
    const failures = [transactionFailure, releaseFailure]
      .filter(
        (failure): failure is { readonly error: unknown } =>
          failure !== undefined && !isStoppedCancellation(failure.error),
      )
      .map((failure) => failure.error)
    if (failures.length > 0) {
      throwFailures(failures, "Remote Tend provisioning failed.")
    }
    if (stoppedDuringTransaction) throw stoppedCancellation
    if (lifetimeAbort.signal.aborted) throw stoppedCancellation
    await raceLifetime(() =>
      options.connection.forward(options.localSocketPath, socketPath),
    )
    return {
      machineId: options.connection.id,
      socketPath: options.localSocketPath,
    }
  }

  return {
    deploy: () => {
      if (stopped) return Promise.reject(unavailable(options.connection.id))
      if (deploying !== undefined) return deploying
      const drain = convergeDeployment()
      const running = drain.catch((error: unknown) => {
        if (isStoppedCancellation(error)) {
          throw unavailable(options.connection.id)
        }
        if (
          retainedMaintenanceFailure !== undefined &&
          !isTransientUnavailable(options.connection.id, error)
        ) {
          throwFailures(
            [error, retainedMaintenanceFailure],
            "Remote Tend provisioning and cache maintenance failed.",
          )
        }
        throw error
      })
      deploymentDrain = drain
      deploying = running
      const clearDeployment = () => {
        if (deploying === running) deploying = undefined
        if (deploymentDrain === drain) deploymentDrain = undefined
      }
      void running.then(clearDeployment, clearDeployment)
      return running
    },
    stop: () => {
      if (stopping !== undefined) return stopping
      stopped = true
      lifetimeAbort.abort(stoppedCancellation)
      const drain = deploymentDrain
      stopping = (async () => {
        if (drain === undefined) return
        try {
          await drain
        } catch (error) {
          if (!isStoppedCancellation(error)) throw error
        }
      })()
      return stopping
    },
  }
}

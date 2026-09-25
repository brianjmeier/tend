/** Provision and join Tend's daemon implementation on Linux/x64 SSH homes. */

import { Effect } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { daemonLog, daemonLogPathFor, type DaemonLog } from "../runtime/daemon-log"

import type {
  SshConnection,
  SshCommandResult,
  SshCustodyProcess,
} from "./machine-ssh"
import { createSshProcessRetirer, remoteUserCommand } from "./machine-ssh"
import { unsupportedMachineMessage } from "../runtime/product-copy"
import type { ConnectionFailureReason } from "../../../../packages/protocol/src/connection-state"
import { uploadDeadlineMs } from "../../../../packages/protocol/src/request-limits"
import {
  isMachineUnavailable,
  isStoppedCancellation,
  MachineUnavailable,
  RemoteDaemonNotReady,
  StoppedCancellation,
} from "./machine-failures"
import { startPollBackoff } from "../runtime/backoff-schedules"
import {
  runActivePairTransaction,
  runHealthCheckedActivePairActivation,
  stageActivePairCandidate,
} from "./provision-activation"
import { RECOVER_TRANSACTION_STATE } from "./provision-transaction-recovery"
import {
  CLEAN_ACTIVE_PREVIOUS,
  MOVE_ACTIVE_TO_PREVIOUS,
  PREPARE_ACTIVE_GENERATION,
  PROMOTE_ACTIVE_GENERATION,
  PUBLISH_ACTIVE_MANIFEST,
  RESTORE_PREVIOUS_ACTIVE_GENERATION,
  sameActiveGenerationIdentity,
  type ActiveGenerationIdentity,
  WRITE_ACTIVE_MANIFEST_TEMP,
} from "./provision-activation-filesystem"
import {
  deriveArtifactGeneration,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  isBuildIdentity,
  type ArtifactGeneration,
} from "../../../../packages/protocol/src/wire-vocabulary"
import {
  describeBuildSkew,
  relateBuilds,
  type BuildSkew,
} from "../../../../packages/protocol/src/build-version"
export type { BuildSkew } from "../../../../packages/protocol/src/build-version"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { START_DETACHED_PROVISION_COMMAND } from "./provision-lock-command"
import { withProvisionLockLease } from "./provision-lock-lease"
import { ASSERT_EXACT_EMPTY_PROVISION_GATE } from "./provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { prepareCurrentClientProvisionFence } from "./current-client-provision-fence"
import {
  decodeRemoteDaemonHealthIdentity,
  remoteDaemonHealthCommand,
} from "./remote-daemon-health"
import { EXACT_ACTIVE_REMOTE_DAEMON_PROCESS } from "./remote-daemon-process-identity"
import {
  observePersistentRemoteDaemon,
  observePersistentRemoteDaemonStanding,
  provePersistentRemoteDaemonAdoption,
  type PersistentRemoteDaemonObservation,
} from "./persistent-remote-daemon-adoption"
import {
  proveRemoteUserServicePrerequisites,
  proveRemoteUserServiceQuiescent,
  proveRemoteUserServiceRestartBackoff,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import {
  observePersistentActiveCustody,
  type PersistentActiveCustody,
} from "./persistent-active-custody"
import { runManagedPersistentSetup } from "./managed-persistent-setup"
import { managedFreshIntent, managedFreshIntentCommand, managedFreshIntentPresenceCommand, type ManagedFreshIntent } from "./managed-fresh-cutover-intent"
import { preparePersistentServiceCandidate } from "./persistent-service-candidate"
import { preparePersistentRemoteRootCommand, publishPrivateRemoteFileCommand, stopLegacyRemoteDaemonCommand, withPersistentRemoteGate } from "./remote-maintenance-commands"
import { decodeRemoteStateAuthorityProbe, remoteStateAuthorityProbeCommand } from "./remote-state-authority"
import { REMOTE_STATE_MIGRATION_MODE_FLAG } from "./remote-state-migration-entry"
import { encodeMachineGrantAuthority, machineGrantAuthorityPath, type MachineGrantAuthority } from "./machine-grant-authority"
import { report } from "../runtime/report"
import { throwFailures } from "../../../../packages/protocol/src/errors"

export type RemoteDaemonChannel = {
  readonly machineId: string
  readonly socketPath: string
  /** Present exactly when the remote runs a newer Tend than this one and
   *  no downgrade was chosen: the daemon was joined as it stands. */
  readonly skew?: BuildSkew
}

/** The person's explicit downgrade choice for one machine: the remote
 *  build they agree to replace with this one. Read at every deployment,
 *  so writing the file and reconnecting is the whole ritual — and spent by
 *  the one attempt it authorizes, so a standing choice never re-arms the
 *  downgrade at the next reconnect. */
export type DowngradeChoice = Readonly<{
  /** Where the choice is written — named in the skew sentence. */
  path: string
  /** The chosen remote build, or undefined when nothing was chosen. */
  read(): Promise<string | undefined>
  /** Spend the choice: called once the downgrade is decided, before any
   *  remote mutation, whether or not the attempt then succeeds. */
  consume(): Promise<void>
}>

/** How long a remote daemon has to answer health with the exact identity
 *  after it was started or adopted. The first run of a generation expands
 *  a runtime and reads a whole state document, so it gets the longer bound
 *  (CS-04: at least 60 s, log-attached). */
export const REMOTE_READINESS_TIMEOUT_MS = 60_000
export const REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS = 120_000
const REMOTE_LOG_TAIL_LINES = 40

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

const INSPECT_TRANSACTION_LOCK = `
set -eu
root=$1
lock=$2
expected_uid=$3
wanted_token=$4
holder=$5
gate=$6
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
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
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
# Only a process whose argv carries the holder's own name can be the
# holder, so one grep lists those and the exact check below forks per
# candidate, not per process on the machine. A file that vanishes or is
# unreadable is not listed, as the exact check would skip it.
candidates=$(grep -l -s -F -e tend-lock-holder -- "$proc_root"/[1-9]*/cmdline || :)
for cmdline in $candidates; do
  pid=\${cmdline#"$proc_root"/}
  pid=\${pid%/cmdline}
  status="$proc_root/$pid/status"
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
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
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
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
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
      [ "$(stat -c %s "$active/$name")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ] ;;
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
  [ "$(stat -c %s "$active/daemon.mjs")" -le ${LINUX_DAEMON_BUNDLE_MAX_BYTES} ]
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
        maximum=${LINUX_DAEMON_BUNDLE_MAX_BYTES} ;;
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
      maximum=${LINUX_DAEMON_BUNDLE_MAX_BYTES} ;;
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
${EXACT_ACTIVE_REMOTE_DAEMON_PROCESS}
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
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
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

/** The speakable refusal, with the reason and the local cause behind it
 *  where there is one: a validation, an artifact read or a plan that failed
 *  on this side used to collapse into the bare unreachable sentence. */
const unavailable = (machineId: string, reason?: ConnectionFailureReason, cause?: unknown): Error =>
  new MachineUnavailable({
    machineId,
    ...(reason === undefined ? {} : { reason }),
    ...(cause === undefined ? {} : { cause }),
  })

/* Heavy remote work needs more than the control-command budget; the
   body-sized deadline is `uploadDeadlineMs` in the shared request limits. */
const uploadTimeoutMs = uploadDeadlineMs
const REMOTE_HASH_TIMEOUT_MS = 120_000 // sha256 over ≤256 MiB, loaded disk
const REMOTE_INSTALL_TIMEOUT_MS = 300_000 // gunzip + double hash + writes

const isTransientUnavailable = (machineId: string, error: unknown): boolean =>
  isMachineUnavailable(error, machineId)

const unsupported = (machineId: string): Error =>
  new Error(unsupportedMachineMessage(machineId))

const exactLine = (value: string, expected: RegExp): string | undefined => {
  if (value.length > 256 || /[\u0000\r\u007f]/.test(value)) return undefined
  const line = value.endsWith("\n") ? value.slice(0, -1) : value
  return expected.test(line) ? line : undefined
}

const homeFromPasswdRecord = (
  result: SshCommandResult,
  remoteUid: string,
): string | undefined => {
  if (
    result.exitCode !== 0 ||
    result.stdout.length > 4096 ||
    !result.stdout.endsWith("\n") ||
    /[\u0000\r]/.test(result.stdout)
  ) {
    return undefined
  }
  const line = result.stdout.slice(0, -1)
  if (line.includes("\n")) return undefined
  const fields = line.split(":")
  if (fields.length !== 7 || fields[2] !== remoteUid) return undefined
  const home = fields[5]
  return home !== undefined && /^\/[A-Za-z0-9_./-]{1,1023}$/.test(home)
    ? home
    : undefined
}

export const createRemoteDaemonProvisioner = (options: {
  readonly scope: DaemonScope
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
  /** Separately pinned phone-only entry for an ordinary persistent machine;
   * read only if the Linux descriptor declares it. */
  readonly readPhoneProbeBundle?: () => Promise<Uint8Array<ArrayBuffer>>
  /** Normal managed SSH installs alone: a fresh transient first becomes a
   *  persistent user service before a client is returned. Maintenance and
   *  bounded smoke callers leave this absent. */
  readonly managedFresh?: boolean
  /** Optional home-issued verifier staged before the fresh service starts;
   *  absent when no home/key-phone authority exists. Never a phone door. */
  readonly readHomeGrantAuthority?: () => Promise<MachineGrantAuthority | undefined>
  readonly sleep?: (milliseconds: number) => Promise<void>
  /** The clock the readiness bounds are judged on; tests advance it. */
  readonly now?: () => number
  /** The machine's human spelling for the skew sentence; the connection's
   *  host by default. */
  readonly label?: string
  readonly downgradeChoice?: DowngradeChoice
  /** Where skew, downgrade and readiness failures are narrated. */
  readonly log?: Pick<DaemonLog, "info" | "warn" | "error">
}): RemoteDaemonProvisioner => {
  const sleep = options.sleep ?? Bun.sleep
  const now = options.now ?? Date.now
  const log = options.log ?? daemonLog
  const label = options.label ?? options.connection.host
  /* Set while a deployment adopts a newer remote; reported on its channel. */
  let adoptedSkew: BuildSkew | undefined
  let deploying: Promise<RemoteDaemonChannel> | undefined
  type Attempt = {
    outcome?: { readonly error: unknown } | { readonly channel: RemoteDaemonChannel }
  }
  let attempt: Attempt | undefined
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
    throw unavailable(options.connection.id, "local", new Error("The carried build id or Bun version is not a valid identity."))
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
      .catch((error: unknown) => {
        throw unavailable(options.connection.id, "local", error)
      }))

  const forwardDaemon = async (
    socketPath: string,
  ): Promise<RemoteDaemonChannel> => {
    if (lifetimeAbort.signal.aborted) throw stoppedCancellation
    await raceLifetime(() =>
      options.connection.forward(options.localSocketPath, socketPath),
    )
    return {
      machineId: options.connection.id,
      socketPath: options.localSocketPath,
      ...(adoptedSkew === undefined ? {} : { skew: adoptedSkew }),
    }
  }

  /**
   * Builds compare by order (CS-04). An older or incomparable remote is
   * replaced by this build; a newer one is adopted as it stands — and named,
   * so the person sees the skew — unless they chose the downgrade by naming
   * exactly that remote build. Same build, different generation stays a
   * rebuild the caller converges, as before.
   */
  const judgeRemoteBuild = async (
    remoteBuildId: string,
  ): Promise<"newer" | "converge"> => {
    if (relateBuilds(options.buildId, remoteBuildId) !== "remote-newer") {
      return "converge"
    }
    const choice = options.downgradeChoice
    let chosen: string | undefined
    if (choice !== undefined) {
      try {
        chosen = await choice.read()
      } catch (error) {
        log.warn(
          `The downgrade choice at ${choice.path} could not be read; ${label} keeps Tend ${remoteBuildId}.`,
          error,
        )
      }
    }
    if (choice !== undefined && chosen === remoteBuildId) {
      /* The choice is spent by this attempt, not by its success: a file
         that stood would downgrade the machine again at every reconnect,
         and retry a failed downgrade for a readiness bound each time. A
         choice that cannot be spent is no choice, for the same reason. */
      let spent = false
      try {
        await choice.consume()
        spent = true
      } catch (error) {
        log.warn(
          `The downgrade choice at ${choice.path} could not be consumed; ${label} keeps Tend ${remoteBuildId}.`,
          error,
        )
      }
      if (spent) {
        log.warn(
          `Downgrading ${label} from Tend ${remoteBuildId} to ${options.buildId}, as chosen in ${choice.path}.`,
        )
        return "converge"
      }
    }
    adoptedSkew = {
      remoteBuildId,
      localBuildId: options.buildId,
      ...(choice === undefined ? {} : { choicePath: choice.path }),
    }
    log.warn(describeBuildSkew({ machineLabel: label, ...adoptedSkew }))
    return "newer"
  }

  /** The remote daemon log's tail, for a readiness failure's message. */
  const remoteLogTail = async (stateDirectory: string): Promise<string> => {
    try {
      const answer = await runRemote([
        "sh",
        "-c",
        'tail -n "$2" -- "$1" 2>/dev/null || true',
        "tend-log-tail",
        daemonLogPathFor(stateDirectory),
        String(REMOTE_LOG_TAIL_LINES),
      ])
      const tail = answer.exitCode === 0 ? answer.stdout.trimEnd() : ""
      return tail.length === 0 ? "(the remote daemon log is empty or absent)" : tail
    } catch (error) {
      if (isStoppedCancellation(error)) throw error
      return "(the remote daemon log could not be read)"
    }
  }

  const readinessFailure = async (
    what: string,
    timeoutMs: number,
    stateDirectory: string,
  ): Promise<never> => {
    const tail = await remoteLogTail(stateDirectory)
    const detail =
      `${what} did not become ready within ${Math.round(timeoutMs / 1000)} s. ` +
      `Remote daemon log tail:\n${tail}`
    log.error(
      `The remote Tend daemon on "${options.connection.id}" did not become ready within ${Math.round(timeoutMs / 1000)} s.`,
      tail,
    )
    throw new RemoteDaemonNotReady({ machineId: options.connection.id, detail })
  }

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
  ): Promise<"missing" | "matching" | "mismatch" | "newer"> => {
    const answer = await runRemote(remoteDaemonHealthCommand(plan.socket.path))
    if (answer.exitCode === 0) {
      const identity = decodeRemoteDaemonHealthIdentity(answer)
      if (identity === undefined) throw unavailable(options.connection.id, "refused", new Error("The remote daemon's health answer is malformed."))
      const desired = await readDesiredArtifact()
      if (
        identity.buildId === options.buildId &&
        identity.artifactGeneration === desired.generation
      ) {
        return "matching"
      }
      return (await judgeRemoteBuild(identity.buildId)) === "newer"
        ? "newer"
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

  /* Readiness is a deadline, not a try count (CS-04): a first run expands
     a runtime and restores a state document, and 30 polls held at 500 ms
     gave it ~14 s. The bound is judged on `now`, so a slow machine is not
     also punished by the poll cadence. */
  const awaitStarted = async (
    socketPath: string,
    stateDirectory: string,
  ): Promise<void> => {
    const backoff = startPollBackoff()
    const deadline = now() + REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS
    for (;;) {
      const answer = await runRemote(remoteDaemonHealthCommand(socketPath))
      if (answer.exitCode === 0) {
        const identity = decodeRemoteDaemonHealthIdentity(answer)
        const desired = await readDesiredArtifact()
        if (
          identity?.buildId === options.buildId &&
          identity.artifactGeneration === desired.generation
        ) {
          return
        }
        throw unavailable(options.connection.id, "refused", new Error("The started daemon answers as another build or artifact generation."))
      }
      if (now() >= deadline) break
      await sleep(backoff.next())
    }
    /* The host answered every probe; its daemon never came up. */
    return readinessFailure(
      "The started daemon",
      REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS,
      stateDirectory,
    )
  }

  const awaitPersistentAdoption = async (
    service: RemoteUserServicePlan,
    expected: Readonly<{
      activeIdentity: PersistentRemoteDaemonObservation["activeIdentity"]
      health: PersistentRemoteDaemonObservation["health"]
    }>,
    timeoutMs: number = REMOTE_READINESS_TIMEOUT_MS,
  ): Promise<void> => {
    const backoff = startPollBackoff()
    const deadline = now() + timeoutMs
    let lastFailure: unknown
    for (;;) {
      try {
        await provePersistentRemoteDaemonAdoption(
          {
            service,
            expectedActiveIdentity: expected.activeIdentity,
            expectedHealth: {
              buildId: expected.health.buildId,
              generation: expected.health.generation,
            },
          },
          runRemote,
        )
        return
      } catch (error) {
        if (isStoppedCancellation(error)) throw error
        lastFailure = error
      }
      if (now() >= deadline) break
      await sleep(backoff.next())
    }
    if (isStoppedCancellation(lastFailure)) throw lastFailure
    return readinessFailure(
      "The persistent service",
      timeoutMs,
      service.daemon.stateDirectory,
    )
  }

  const restorePersistentGeneration = async <T>(input: Readonly<{
    service: RemoteUserServicePlan
    previousPath: string
    rejectedPath: string
    ownerUid: string
    previousIdentity: ActiveGenerationIdentity
    candidateIdentity: ActiveGenerationIdentity
    serviceAlreadyStopped?: boolean
    proveRestored(): Promise<T>
  }>): Promise<T> => {
    /* systemd stop waits for the service main process. Only then is it safe
       to restore the byte-bound predecessor generation. */
    if (input.serviceAlreadyStopped !== true) {
      await requireSuccess(input.service.lifecycle.stop)
    }
    const daemon = input.service.daemon
    const restored = await runRemote([
      "sh",
      "-c",
      RESTORE_PREVIOUS_ACTIVE_GENERATION,
      "tend-active-restore",
      daemon.root,
      daemon.active.directory,
      input.previousPath,
      input.rejectedPath,
      input.ownerUid,
      input.previousIdentity.runtimeDigest,
      String(input.previousIdentity.runtimeBytes),
      input.previousIdentity.bundleDigest,
      String(input.previousIdentity.bundleBytes),
      input.candidateIdentity.runtimeDigest,
      String(input.candidateIdentity.runtimeBytes),
      input.candidateIdentity.bundleDigest,
      String(input.candidateIdentity.bundleBytes),
    ])
    if (restored.exitCode !== 0 || restored.stdout !== "restored-v1\n") {
      throw unavailable(options.connection.id)
    }
    await requireSuccess(input.service.lifecycle.start)
    return input.proveRestored()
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
    adoptedSkew = undefined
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
            throw unavailable(options.connection.id, "local", new Error("The carried Linux artifacts do not match their descriptor."))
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
        } catch (error) {
          /* A local read that failed keeps its cause; an already-tagged
             refusal passes through with its own. */
          throw isMachineUnavailable(error, options.connection.id)
            ? error
            : unavailable(options.connection.id, "local", error)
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

    let persistentService: RemoteUserServicePlan | undefined
    let freshService: RemoteUserServicePlan | undefined
    let freshIntentRecord: ManagedFreshIntent | undefined
    let persistentIntentRecord: ManagedFreshIntent | undefined
    const clearManagedIntent = async (service: RemoteUserServicePlan, intent: ManagedFreshIntent): Promise<void> => {
      const cleared = await directRunRemote(managedFreshIntentCommand("clear", service, remoteUid, intent))
      if (cleared.exitCode !== 0 || cleared.stdout !== "cleared-v1\n") {
        throw unavailable(options.connection.id, "refused", new Error("The proven managed cutover intent could not be retired."))
      }
    }
    if (options.remoteRoot === undefined) {
      const homeAnswer = await directRunRemote(
        [
          "/bin/sh",
          "-c",
          'set -eu; [ "$#" = 1 ]; command -v getent >/dev/null; exec getent passwd "$1"',
          "tend-user-home-probe",
          remoteUid,
        ],
      )
      const remoteHome = homeFromPasswdRecord(homeAnswer, remoteUid)
      if (remoteHome === undefined) throw unsupported(options.connection.id)
      let fence: Awaited<
        ReturnType<typeof prepareCurrentClientProvisionFence>
      >
      try {
        fence = await prepareCurrentClientProvisionFence({
          remoteUid,
          remoteHome,
          machineId: options.connection.id,
          runRemote: directRunRemote,
        })
      } catch (error) {
        if (isStoppedCancellation(error)) throw error
        throw unavailable(options.connection.id)
      }
      if (options.managedFresh === true) {
        const presence = await directRunRemote(managedFreshIntentPresenceCommand(fence.service, remoteUid))
        if (presence.exitCode !== 0 || !/^(missing|present)-v1\n$/.test(presence.stdout)) {
          throw unavailable(options.connection.id, "refused", new Error("The managed fresh cutover intent is missing its exact owner or expected content."))
        }
        const present = presence.stdout === "present-v1\n"
        if (fence.authority === "fresh" || present) {
          const desired = await readDesiredArtifact()
          const intent = managedFreshIntent({
            service: fence.service,
            ownerUid: remoteUid,
            machineId: options.connection.id,
            generation: desired.generation,
          })
          if (present) {
            const exact = await directRunRemote(managedFreshIntentCommand("observe", fence.service, remoteUid, intent))
            if (exact.exitCode !== 0 || exact.stdout !== "present-v1\n") {
              throw unavailable(options.connection.id, "refused", new Error("The managed fresh cutover intent is missing its exact owner or expected content."))
            }
          }
          if (fence.authority === "fresh" && !present) {
            const prepared = await directRunRemote(preparePersistentRemoteRootCommand({ daemon: fence.service.daemon, ownerUid: remoteUid }))
            if (prepared.exitCode !== 0) throw unavailable(options.connection.id, "refused", new Error("The managed installation root could not be prepared safely."))
            const publication = publishPrivateRemoteFileCommand({
              path: intent.path, ownerUid: remoteUid, contents: intent.text,
              token: crypto.randomUUID().replaceAll("-", ""),
            })
            const written = await directRunRemote(publication.argv, { stdin: publication.stdin })
            if (written.exitCode !== 0) throw unavailable(options.connection.id, "refused", new Error("The managed fresh cutover intent could not be published."))
          }
          /* Only an exact marker makes an interrupted transient a resumable
           * fresh setup; a bona fide legacy install keeps its old path. */
          if (fence.authority === "fresh" || fence.authority === "legacy") {
            freshIntentRecord = intent
            freshService = fence.service
          }
          if (fence.authority === "persistent") persistentIntentRecord = intent
        }
      }
      if (fence.authority === "persistent") {
        const desired = await readDesiredArtifact()
        const desiredIdentity: ActiveGenerationIdentity = {
          runtimeDigest: desired.descriptor.runtime.sha256,
          runtimeBytes: desired.descriptor.runtime.bytes,
          bundleDigest: desired.descriptor.daemonBundle.sha256,
          bundleBytes: desired.descriptor.daemonBundle.bytes,
        }
        let exactCurrent = false
        try {
          await provePersistentRemoteDaemonAdoption(
            {
              service: fence.service,
              expectedActiveIdentity: desiredIdentity,
              expectedHealth: {
                buildId: options.buildId,
                generation: desired.generation,
              },
            },
            directRunRemote,
          )
          exactCurrent = true
        } catch (error) {
          if (isStoppedCancellation(error)) throw error
        }
        if (exactCurrent) {
          try {
            if (
              !(await recoveryWouldMutate(
                fence.service.daemon,
                remoteUid,
              ))
            ) {
              if (persistentIntentRecord !== undefined) {
                await clearManagedIntent(fence.service, persistentIntentRecord)
              }
              return forwardDaemon(fence.service.daemon.socket.path)
            }
            persistentService = fence.service
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            throw unavailable(options.connection.id)
          }
        }
        if (persistentService === undefined) {
          try {
            /* Desired equality and standing safety are deliberately separate:
               only one stable, internally consistent predecessor may upgrade. */
            await observePersistentRemoteDaemon(fence.service, directRunRemote)
            persistentService = fence.service
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            try {
              await proveRemoteUserServicePrerequisites(
                fence.service,
                directRunRemote,
              )
            } catch (prerequisiteError) {
              if (isStoppedCancellation(prerequisiteError)) {
                throw prerequisiteError
              }
              throw unavailable(options.connection.id)
            }
            try {
              await proveRemoteUserServiceQuiescent(
                fence.service,
                directRunRemote,
              )
              persistentService = fence.service
            } catch (quiescentError) {
              if (isStoppedCancellation(quiescentError)) throw quiescentError
              try {
                await proveRemoteUserServiceRestartBackoff(
                  fence.service,
                  directRunRemote,
                )
                const custody = await observePersistentActiveCustody(
                  fence.service.daemon,
                  remoteUid,
                  directRunRemote,
                )
                if (
                  custody.previous === undefined ||
                  !sameActiveGenerationIdentity(
                    custody.activeIdentity,
                    desiredIdentity,
                  )
                ) {
                  throw unavailable(options.connection.id)
                }
                persistentService = fence.service
              } catch (backoffError) {
                if (isStoppedCancellation(backoffError)) throw backoffError
                try {
                  const standing = await observePersistentRemoteDaemonStanding(
                    fence.service,
                    directRunRemote,
                  )
                  if (
                    !sameActiveGenerationIdentity(
                      standing.activeIdentity,
                      desiredIdentity,
                    ) ||
                    !(await recoveryWouldMutate(
                      fence.service.daemon,
                      remoteUid,
                    ))
                  ) {
                    throw unavailable(options.connection.id)
                  }
                  persistentService = fence.service
                } catch (standingError) {
                  if (isStoppedCancellation(standingError)) throw standingError
                  throw unavailable(options.connection.id)
                }
              }
            }
          }
        }
      }
    }

    let daemonPlan: RemoteDaemonPlan
    try {
      daemonPlan =
        persistentService?.daemon ??
        createRemoteDaemonPlan({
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
    const runLockedTransaction = async (): Promise<void> => {
      if (await recoveryWouldMutate(daemonPlan, remoteUid)) {
        await validateLocalArtifacts()
      }
      const activeState = await recoverTransactionState(daemonPlan, remoteUid)
      /* Another reader may have completed the exact build while this one
         waited. Every shared-state decision begins again under the lock. */
      let initial: "missing" | "matching" | "mismatch" | "newer"
      const activePairDamaged = activeState !== "valid"
      let persistentPredecessor:
        | PersistentRemoteDaemonObservation
        | undefined
      if (persistentService !== undefined) {
        if (activePairDamaged) throw unavailable(options.connection.id)
        let custody: PersistentActiveCustody
        try {
          custody = await observePersistentActiveCustody(
            daemonPlan,
            remoteUid,
            runRemote,
          )
        } catch (error) {
          if (isStoppedCancellation(error)) throw error
          throw unavailable(options.connection.id)
        }
        const desired = await readDesiredArtifact()
        const desiredIdentity: ActiveGenerationIdentity = {
          runtimeDigest: desired.descriptor.runtime.sha256,
          runtimeBytes: desired.descriptor.runtime.bytes,
          bundleDigest: desired.descriptor.daemonBundle.sha256,
          bundleBytes: desired.descriptor.daemonBundle.bytes,
        }
        const restoreDesiredCandidate = async (
          stopFirst = true,
        ): Promise<PersistentRemoteDaemonObservation> => {
          if (
            custody.previous === undefined ||
            !sameActiveGenerationIdentity(
              custody.activeIdentity,
              desiredIdentity,
            )
          ) {
            throw unavailable(options.connection.id)
          }
          const rejected = `${root}/active.incoming-${generationSuffix()}`
          return restorePersistentGeneration({
            service: persistentService,
            previousPath: custody.previous.path,
            rejectedPath: rejected,
            ownerUid: remoteUid,
            previousIdentity: custody.previous.identity,
            candidateIdentity: desiredIdentity,
            serviceAlreadyStopped: !stopFirst,
            proveRestored: async () => {
              try {
                return await observePersistentRemoteDaemon(
                  persistentService,
                  runRemote,
                )
              } catch (error) {
                if (isStoppedCancellation(error)) throw error
                throw unavailable(options.connection.id)
              }
            },
          })
        }
        const provePersistentPrerequisites = async (): Promise<void> => {
          try {
            await proveRemoteUserServicePrerequisites(
              persistentService,
              runRemote,
            )
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            throw unavailable(options.connection.id)
          }
        }
        await provePersistentPrerequisites()
        let observed: PersistentRemoteDaemonObservation
        try {
          observed = await observePersistentRemoteDaemon(
            persistentService,
            runRemote,
          )
        } catch (healthError) {
          if (isStoppedCancellation(healthError)) throw healthError
          const quiescent = await proveRemoteUserServiceQuiescent(
            persistentService,
            runRemote,
          ).then(
            () => true,
            (error: unknown) => {
              if (isStoppedCancellation(error)) throw error
              return false
            },
          )
          if (quiescent) {
            await provePersistentPrerequisites()
            if (
              custody.previous !== undefined &&
              sameActiveGenerationIdentity(
                custody.activeIdentity,
                desiredIdentity,
              )
            ) {
              observed = await restoreDesiredCandidate(false)
              custody = await observePersistentActiveCustody(
                daemonPlan,
                remoteUid,
                runRemote,
              )
            } else {
              if (custody.previous !== undefined) {
                throw unavailable(options.connection.id)
              }
              await requireSuccess(persistentService.lifecycle.start)
              observed = await observePersistentRemoteDaemon(
                persistentService,
                runRemote,
              )
            }
          } else {
            const restarting = await proveRemoteUserServiceRestartBackoff(
              persistentService,
              runRemote,
            ).then(
              () => true,
              (error: unknown) => {
                if (isStoppedCancellation(error)) throw error
                return false
              },
            )
            if (restarting) {
              await provePersistentPrerequisites()
              if (
                custody.previous === undefined ||
                !sameActiveGenerationIdentity(
                  custody.activeIdentity,
                  desiredIdentity,
                )
              ) {
                throw unavailable(options.connection.id)
              }
              await requireSuccess(persistentService.lifecycle.stop)
              await proveRemoteUserServiceQuiescent(
                persistentService,
                runRemote,
              )
              custody = await observePersistentActiveCustody(
                daemonPlan,
                remoteUid,
                runRemote,
              )
              observed = await restoreDesiredCandidate(false)
              custody = await observePersistentActiveCustody(
                daemonPlan,
                remoteUid,
                runRemote,
              )
            } else {
              try {
                const standing = await observePersistentRemoteDaemonStanding(
                  persistentService,
                  runRemote,
                )
                if (
                  custody.previous === undefined ||
                  !sameActiveGenerationIdentity(
                    standing.activeIdentity,
                    desiredIdentity,
                  )
                ) {
                  throw unavailable(options.connection.id)
                }
                observed = await restoreDesiredCandidate()
                custody = await observePersistentActiveCustody(
                  daemonPlan,
                  remoteUid,
                  runRemote,
                )
              } catch (standingError) {
                if (isStoppedCancellation(standingError)) throw standingError
                throw unavailable(options.connection.id)
              }
            }
          }
        }

        if (
          sameActiveGenerationIdentity(
            observed.activeIdentity,
            desiredIdentity,
          )
        ) {
          try {
            await awaitPersistentAdoption(persistentService, {
              activeIdentity: desiredIdentity,
              health: {
                buildId: options.buildId,
                generation: desired.generation,
              },
            })
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            if (custody.previous === undefined) {
              throw unavailable(options.connection.id)
            }
            observed = await restoreDesiredCandidate()
            custody = await observePersistentActiveCustody(
              daemonPlan,
              remoteUid,
              runRemote,
            )
          }
        }
        const exactGeneration = sameActiveGenerationIdentity(
          observed.activeIdentity,
          desiredIdentity,
        )
        if (
          !exactGeneration &&
          (await judgeRemoteBuild(observed.health.buildId)) === "newer"
        ) {
          /* A healthy newer service is joined untouched: no custody clean,
             no predecessor, no unit mutation. */
          initial = "newer"
        } else if (exactGeneration) {
          if (custody.previous !== undefined) {
            await requireSuccess([
              "sh",
              "-c",
              CLEAN_ACTIVE_PREVIOUS,
              "tend-active-clean-previous",
              custody.previous.path,
              remoteUid,
            ])
          }
          initial = "matching"
        } else {
          if (custody.previous !== undefined) {
            await requireSuccess([
              "sh",
              "-c",
              CLEAN_ACTIVE_PREVIOUS,
              "tend-active-clean-previous",
              custody.previous.path,
              remoteUid,
            ])
            custody = await observePersistentActiveCustody(
              daemonPlan,
              remoteUid,
              runRemote,
            )
          }
          persistentPredecessor = observed
          initial = "mismatch"
        }
      } else {
        initial = await probe(
          daemonPlan,
          remoteUid,
          lockToken,
          async () => {
            await validateLocalArtifacts()
          },
        )
      }
      /* A newer remote is adopted as it stands: nothing below may mutate a
         tree this build does not know. The channel reports the skew. */
      if (initial === "newer") return
      if (activePairDamaged && initial !== "missing") {
        /* Persistent authority is never repaired through direct PID
           retirement: systemd is its sole process owner. */
        if (persistentService !== undefined) {
          throw unavailable(options.connection.id)
        }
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
        const activeStage = `${root}/active.incoming-${generationSuffix()}`
        const previousActive = `${root}/active.previous-${generationSuffix()}`
        const activePair = {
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
        }
        if (
          persistentService !== undefined &&
          persistentPredecessor !== undefined
        ) {
          await stageActivePairCandidate(activePair)
          /* Quiesce the sole process owner before changing the active path.
             A lost client can then resume from filesystem custody without an
             old process running from a renamed generation. */
          await requireSuccess(persistentService.lifecycle.stop)
          const desiredAdoption = {
            activeIdentity: {
              runtimeDigest,
              runtimeBytes,
              bundleDigest,
              bundleBytes,
            },
            health: {
              buildId: options.buildId,
              generation: deriveArtifactGeneration(runtimeDigest, bundleDigest),
            },
          }
          const activation = await runHealthCheckedActivePairActivation({
            moveActiveToPrevious: activePair.moveActiveToPrevious,
            promoteGeneration: activePair.promoteGeneration,
            startCandidate: async () => {
              await requireSuccess(persistentService.lifecycle.start)
            },
            proveCandidate: () =>
              awaitPersistentAdoption(
                persistentService,
                desiredAdoption,
                REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS,
              ),
            rollbackCandidate: async () => {
              await restorePersistentGeneration({
                service: persistentService,
                previousPath: previousActive,
                rejectedPath: activeStage,
                ownerUid: remoteUid,
                previousIdentity: persistentPredecessor.activeIdentity,
                candidateIdentity: {
                  runtimeDigest,
                  runtimeBytes,
                  bundleDigest,
                  bundleBytes,
                },
                proveRestored: () =>
                  awaitPersistentAdoption(
                    persistentService,
                    persistentPredecessor,
                  ),
              })
            },
            cleanPrevious: activePair.cleanPrevious,
          })
          if (activation.maintenanceFailure !== undefined) {
            report(
              `[tend] remote active-generation cleanup failed on "${options.connection.id}":`,
              activation.maintenanceFailure,
            )
          }
        } else {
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
          await runActivePairTransaction(activePair)
          const started = await runRemote([
            "sh",
            "-c",
            START_DETACHED_PROVISION_COMMAND,
            "tend-start",
            ...daemonPlan.process.launcherArgv,
          ])
          const launcherPid =
            started.exitCode === 0 &&
            /^[1-9][0-9]{0,9}\n$/.test(started.stdout)
              ? started.stdout.slice(0, -1)
              : undefined
          if (launcherPid === undefined) {
            throw unavailable(options.connection.id)
          }
          try {
            await awaitStarted(socketPath, daemonPlan.stateDirectory)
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
        report(
          `[tend] remote artifact maintenance failed on "${options.connection.id}" ` +
            `(the next deploy will report it):`,
          error instanceof Error ? error.message : error,
        )
        retainedMaintenanceFailure = error
      }
    }
    const convergeTransient = () => withProvisionLockLease({
      targets: [
        {
          identity: {
            root,
            lockPath: daemonPlan.provision.lockPath,
            gatePath,
            uid: remoteUid,
            token: lockToken,
          },
          acquire: async () => {
            const holder = await acquireTransactionLock(
              daemonPlan,
              remoteUid,
              lockToken,
            )
            return {
              exited: holder.exited,
              release: () =>
                releaseTransactionLock(
                  daemonPlan,
                  remoteUid,
                  lockToken,
                  holder,
                ),
            }
          },
        },
      ],
      execute: directRunRemote,
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript: runTransactionCommand,
      lostError: () => unavailable(options.connection.id),
      isCancellation: isStoppedCancellation,
      failureMessage: "Remote Tend provisioning failed.",
      operation: async (lease) => {
        runRemote = lease.runRemote
        try {
          await runLockedTransaction()
        } finally {
          runRemote = directRunRemote
        }
      },
    })
    if (freshService === undefined) await convergeTransient()
    if (persistentIntentRecord !== undefined) {
      if (persistentService === undefined) throw unavailable(options.connection.id)
      const desired = await readDesiredArtifact()
      await provePersistentRemoteDaemonAdoption({
        service: persistentService,
        expectedActiveIdentity: {
          runtimeDigest: desired.descriptor.runtime.sha256,
          runtimeBytes: desired.descriptor.runtime.bytes,
          bundleDigest: desired.descriptor.daemonBundle.sha256,
          bundleBytes: desired.descriptor.daemonBundle.bytes,
        },
        expectedHealth: { buildId: options.buildId, generation: desired.generation },
      }, directRunRemote)
      await clearManagedIntent(persistentService, persistentIntentRecord)
    }
    if (freshService !== undefined) {
      const service = freshService
      const desired = await readDesiredArtifact()
      const expected = {
        activeIdentity: {
          runtimeDigest: desired.descriptor.runtime.sha256,
          runtimeBytes: desired.descriptor.runtime.bytes,
          bundleDigest: desired.descriptor.daemonBundle.sha256,
          bundleBytes: desired.descriptor.daemonBundle.bytes,
        },
        health: { buildId: options.buildId, generation: desired.generation },
      }
      const freshToken = () => crypto.randomUUID().replaceAll("-", "")
      await runManagedPersistentSetup({
        /* This one per-machine deployment promise owns the transient lease,
         * its release, and the later cutover before any client is forwarded. */
        convergeTransient,
        provePersistentPrerequisites: async () => {
          const linger = await directRunRemote(service.preflight.linger)
          if (linger.exitCode !== 0 || linger.stdout !== "yes\n") {
            throw new Error("The remote account needs linger enabled before Tend can install its managed user service.")
          }
          const manager = await directRunRemote(service.preflight.manager)
          if (manager.exitCode !== 0) {
            throw new Error("The remote systemd user manager must be running before Tend can install its managed user service.")
          }
        },
        prepareCandidate: async () => {
          const phoneProbeBundle = desired.descriptor.phoneProbeBundle === undefined
            ? undefined
            : await options.readPhoneProbeBundle?.()
          await preparePersistentServiceCandidate({
            source: daemonPlan,
            service,
            ownerUid: remoteUid,
            descriptor: desired.descriptor,
            ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle }),
            token: freshToken,
            runRemote: (argv, runOptions) => directRunRemote(argv, runOptions),
          })
          const authority = await options.readHomeGrantAuthority?.()
          if (authority !== undefined) {
            if (authority.machineId !== options.connection.id) throw unavailable(options.connection.id)
            const publication = publishPrivateRemoteFileCommand({
              path: machineGrantAuthorityPath(service.daemon.root), ownerUid: remoteUid,
              contents: encodeMachineGrantAuthority(authority), token: freshToken(),
            })
            const answer = await directRunRemote(publication.argv, { stdin: publication.stdin })
            if (answer.exitCode !== 0) throw unavailable(options.connection.id, "refused", new Error("The machine grant authority could not be staged."))
          }
        },
        /* These are structural fences: the transient lease is already gone,
         * and no channel has been forwarded to the gateway or a context. */
        fenceUnpublishedClient: async () => {},
        unfenceUnpublishedClient: async () => {},
        releaseTransientConvergence: async () => {},
        stopTransient: () => requireSuccess(stopLegacyRemoteDaemonCommand({ daemon: daemonPlan, ownerUid: remoteUid })),
        migrate: async () => {
          const migration = await directRunRemote(withPersistentRemoteGate({
            daemon: service.daemon,
            ownerUid: remoteUid,
            argv: [
              daemonPlan.active.runtimePath,
              daemonPlan.active.bundlePath,
              REMOTE_STATE_MIGRATION_MODE_FLAG,
              remoteUid,
              daemonPlan.stateDirectory,
              service.daemon.stateDirectory,
              freshToken(),
            ],
          }))
          if (migration.exitCode !== 0 || !/^tend-remote-state-migration-v1 (published|adopted)\n$/.test(migration.stdout)) {
            throw unavailable(options.connection.id, "refused", new Error("The fresh managed state migration was refused."))
          }
        },
        startPersistent: () => requireSuccess(service.lifecycle.start),
        provePersistent: async () => {
          await awaitPersistentAdoption(service, expected, REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS)
          if (freshIntentRecord === undefined) throw unavailable(options.connection.id)
          await clearManagedIntent(service, freshIntentRecord)
        },
        restoreTransient: async () => {
          /* A migration may have committed before its answer was lost. Ask
           * the machine which authority stands; never start a second legacy
           * writer beside a published persistent state. */
          const observed = await directRunRemote(remoteStateAuthorityProbeCommand({
            remoteUid,
            legacyStateDirectory: daemonPlan.stateDirectory,
            persistentStateDirectory: service.daemon.stateDirectory,
          }))
          const authority = decodeRemoteStateAuthorityProbe(observed.exitCode, observed.stdout)
          if (authority === "persistent") {
            await requireSuccess(service.lifecycle.start)
            await awaitPersistentAdoption(service, expected, REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS)
            return
          }
          if (authority !== "legacy") throw unavailable(options.connection.id)
          const health = await directRunRemote(remoteDaemonHealthCommand(daemonPlan.socket.path))
          const identity = health.exitCode === 0 ? decodeRemoteDaemonHealthIdentity(health) : undefined
          if (identity?.buildId === options.buildId && identity.artifactGeneration === desired.generation) return
          const started = await directRunRemote([
            "sh", "-c", START_DETACHED_PROVISION_COMMAND, "tend-start",
            ...daemonPlan.process.launcherArgv,
          ])
          if (started.exitCode !== 0 || !/^[1-9][0-9]{0,9}\n$/.test(started.stdout)) throw unavailable(options.connection.id)
          await awaitStarted(daemonPlan.socket.path, daemonPlan.stateDirectory)
        },
      })
    }
    return forwardDaemon(socketPath)
  }

  const scope = options.scope.child(beginShutdown)
  let stoppingAttempt: Attempt | undefined

  function beginShutdown(): void {
    if (stopped) return
    stopped = true
    stoppingAttempt = attempt
    if (stopping === undefined) stop()
    lifetimeAbort.abort(stoppedCancellation)
  }

  function stop(): Promise<void> {
    if (stopping !== undefined) return stopping
    const completion = Promise.withResolvers<void>()
    stopping = completion.promise
    void stopping.catch(() => undefined)
    void scope.close().then(() => {
      const outcome = stoppingAttempt?.outcome
      if (
        outcome !== undefined && "error" in outcome &&
        !isStoppedCancellation(outcome.error)
      ) {
        throw outcome.error
      }
    }).then(completion.resolve, completion.reject)
    return stopping
  }

  return {
    deploy: () => {
      if (!scope.accepting) return Promise.reject(unavailable(options.connection.id))
      if (deploying !== undefined) return deploying
      const current: Attempt = {}
      const completion = Promise.withResolvers<RemoteDaemonChannel>()
      const running = completion.promise.catch((error: unknown) => {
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
      attempt = current
      deploying = running
      const clearDeployment = () => {
        if (deploying === running) deploying = undefined
        if (attempt === current) attempt = undefined
      }
      void running.then(clearDeployment, clearDeployment)
      scope.runFork(Effect.uninterruptible(Effect.promise(async () => {
        try {
          const channel = await convergeDeployment()
          current.outcome = { channel }
          completion.resolve(channel)
        } catch (error) {
          current.outcome = { error }
          completion.reject(error)
        }
      })))
      return running
    },
    stop,
  }
}

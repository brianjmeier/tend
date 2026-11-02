import { foreignPromise } from "../runtime/foreign-work"
import type { Timers } from "../runtime/timers"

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
  refusedCommand,
  RemoteDaemonNotReady,
  StoppedCancellation,
} from "./machine-failures"
import {
  describeLegacyFenceResidue,
  observeLegacyFence,
  releaseLegacyHolder as releaseSealingLegacyHolder,
  sealLegacyGate,
  standingLegacyFence,
} from "./legacy-fence-custody"
import { startPollBackoff } from "../runtime/backoff-schedules"
import {
  runActivePairTransaction,
  runHealthCheckedActivePairActivation,
  stageActivePairCandidate,
} from "./provision-activation"
import {
  decodeLonePreviousBuild,
  INSPECT_LONE_PREVIOUS_BUILD,
  RECOVER_TRANSACTION_STATE,
} from "./provision-transaction-recovery"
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
import type { BuildSkew } from "../../../../packages/protocol/src/build-version"
export type { BuildSkew } from "../../../../packages/protocol/src/build-version"
import { isBelowFloor } from "../../../../packages/protocol/src/build-version"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { START_DETACHED_PROVISION_COMMAND } from "./provision-lock-command"
import { withProvisionLockLease } from "./provision-lock-lease"
import { ASSERT_EXACT_EMPTY_PROVISION_GATE } from "./provision-gate-seal"
import { runCutoverTransactionCommand } from "./provision-transition-runner"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { CurrentClientProvisionFenceFailure, prepareCurrentClientProvisionFence } from "./current-client-provision-fence"
import {
  decodeRemoteDaemonHealthIdentity,
  describeHealthAnswer,
  remoteDaemonHealthCommand,
} from "./remote-daemon-health"
import { EXACT_ACTIVE_REMOTE_DAEMON_PROCESS } from "./remote-daemon-process-identity"
import {
  observePersistentRemoteDaemon,
  observePersistentRemoteDaemonStanding,
  PersistentRemoteDaemonAdoptionFailure,
  provePersistentRemoteDaemonAdoption,
  type PersistentRemoteDaemonObservation,
} from "./persistent-remote-daemon-adoption"
import {
  createRemoteUserServicePlanAtRung,
  identifyInstalledUnit,
  isBelowLaunchFloor,
  proveRemoteUserServicePrerequisites,
  proveRemoteUserServiceQuiescent,
  proveRemoteUserServiceRestartBackoff,
  remoteUserServiceInstallCommand,
  remoteUserServiceUnitIdentity,
  unitPlanOfDigest,
  unitRungNamed,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import {
  CLEAR_ORPHAN_PREVIOUS_BUILDS,
  CLEAR_PERSISTENT_CANDIDATE_START,
  CLEAR_PREVIOUS_BUILD,
  decodePreviousBuild,
  MARK_PERSISTENT_CANDIDATE_START,
  observePersistentActiveCustody,
  persistentStartIntentLine,
  READ_PREVIOUS_BUILD,
  WRITE_PREVIOUS_BUILD,
  type PersistentActiveCustody,
  type PreviousBuild,
  type StartIntentUnit,
} from "./persistent-active-custody"
import { runManagedPersistentSetup } from "./managed-persistent-setup"
import {
  managedFreshIntent,
  managedFreshIntentCommand,
  managedFreshIntentGeneration,
  managedFreshIntentPresenceCommand,
  managedFreshIntentReadCommand,
  type ManagedFreshIntent,
} from "./managed-fresh-cutover-intent"
import { preparePersistentServiceCandidate, publishPersistentPhoneProbeArtifact } from "./persistent-service-candidate"
import { inspectPrivateRemoteFileCommand, existingMachinePhoneRouteProofCommand, preparePersistentRemoteRootCommand, publishPrivateRemoteFileCommand, stopLegacyRemoteDaemonCommand, withPersistentRemoteGate } from "./remote-maintenance-commands"
import { decodeRemoteStateAuthorityProbe, remoteStateAuthorityProbeCommand } from "./remote-state-authority"
import { REMOTE_STATE_MIGRATION_MODE_FLAG } from "./remote-state-migration-entry"
import { encodeMachineGrantAuthority, machineGrantAuthorityPath, type MachineGrantAuthority } from "./machine-grant-authority"
import type { MachineEndpointIntent } from "./machine-endpoint-ledger"
import { managedPhoneRecoveryReadCommand } from "./managed-phone-activation-recovery-ssh"
import { decodeManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { managedPhoneFilesCommand, retirePreCutoverPhoneFilesCommand,
  recoveryEndpointKeyCommand, recoveryEndpointKeyAgrees,
  activationMarkerStandsCommand } from "./managed-phone-files"
import { report } from "../runtime/report"
import { throwFailures } from "../../../../packages/protocol/src/errors"
import { openRemoteForcedUpdateHold, runtimeHoldFetch, type RemoteForcedUpdateHold } from "./remote-update-hold"
import { printsShape, runRemoteBatch, type RemoteBatchRecord, type RemoteBatchStep, type StdoutShape } from "./remote-command-batch"
import { createRemoteDowngrade, type DowngradeAttempt, type DowngradeChoice } from "./remote-downgrade"

export type RemoteDaemonChannel = {
  readonly machineId: string
  readonly socketPath: string
  readonly skew?: BuildSkew
}

export const REMOTE_READINESS_TIMEOUT_MS = 60_000
export const REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS = 120_000
export const REMOTE_BUSY_READINESS_TIMEOUT_MS = 300_000
const REMOTE_LOG_TAIL_LINES = 40

export type ManagedPhoneEndpoint = Readonly<{
  intent: MachineEndpointIntent
  relayUrl: string
  savedFingerprint?: string
}>

export type ManagedPersistentPhonePreparation = Readonly<{
  service: RemoteUserServicePlan
  activeIdentity: ActiveGenerationIdentity
  artifactDescriptor: LinuxArtifactDescriptor
  phoneState: "inert" | "existing"
}>

export type ManagedPhoneRecoveryPreparation = Readonly<{
  service: RemoteUserServicePlan
  activeIdentity: ActiveGenerationIdentity
  desiredDescriptor: LinuxArtifactDescriptor
  marker: "present" | "missing"
}>

type ManagedPersistentSnapshot = Omit<ManagedPersistentPhonePreparation, "phoneState"> & Readonly<{
  needsRecovery?: true
}>

export type Convergence = Readonly<{ from: string; to: string }>

export type RemoteDaemonProvisioner = {
  deploy(): Promise<RemoteDaemonChannel>
  cancelDeploy(): void
  deploying(): boolean
  /** Read-only fresh proof of the exact persistent service this owner deployed. */
  prepareManagedPhone(): Promise<ManagedPersistentPhonePreparation>
  prepareManagedPhoneRecovery(): Promise<ManagedPhoneRecoveryPreparation>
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

const PREFLIGHT_TARGET = `
set -eu
command -v sh uname stat sha256sum gzip head mv find nohup sed awk cmp readlink curl \
  chmod mkdir rmdir rm cat ln wc kill sleep sort sync grep basename dirname >/dev/null
command -v flock timeout >/dev/null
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
elif [ "$1" = "$wanted_token" ]; then
  printf 'unproven\n'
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

const RECOVERY_MUTATION_CHECK = `
set -eu
root=$1
lock=$2
gate=$3
expected_uid=$4
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
active="$root/active"
if [ -e "$root/active.start-intent" ] || [ -L "$root/active.start-intent" ]; then
  exit 2
fi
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

const unavailable = (machineId: string, reason?: ConnectionFailureReason, cause?: unknown): Error =>
  new MachineUnavailable({
    machineId,
    ...(reason === undefined ? {} : { reason }),
    ...(cause === undefined ? {} : { cause }),
  })

const uploadTimeoutMs = uploadDeadlineMs
const REMOTE_HASH_TIMEOUT_MS = 120_000
const REMOTE_INSTALL_TIMEOUT_MS = 300_000
const CUTOVER_REMOTE_LIMIT_S = 240
const CUTOVER_KILL_GRACE_S = 10
const CUTOVER_EXIT_WAIT_S = CUTOVER_REMOTE_LIMIT_S + CUTOVER_KILL_GRACE_S + 10
const CUTOVER_TIMEOUT_MS = (CUTOVER_REMOTE_LIMIT_S + CUTOVER_KILL_GRACE_S + 20) * 1000
const CUTOVER_EXIT_WAIT_TIMEOUT_MS = (CUTOVER_EXIT_WAIT_S + 20) * 1000

const INERT_PHONE: StdoutShape = [{ literal: "managed-phone-inert-v1\n" }]
const MARKER_STANDING: StdoutShape = [{ literal: "managed-phone-marker-standing-v1\n" }]
const CURRENT_PHONE: StdoutShape = [{ literal: "managed-phone-current-v1\n" }]
const retiredPhoneFiles = (stdout: string): boolean => printsShape(stdout, INERT_PHONE) || printsShape(stdout, CURRENT_PHONE)
const EXISTING_PHONE_ROUTE: StdoutShape = [
  { literal: "existing-phone-route-proved-v1 " },
  { oneOf: "abcdefghijklmnopqrstuvwxyz234567", count: 32 },
  { literal: "\n" },
]

type RemoteInvocation = Readonly<{ argv: readonly string[]; stdin: string }>

type ManagedPhoneProof = Readonly<{
  files: RemoteInvocation
  marker: readonly string[]
  retire: readonly string[]
  route: () => RemoteInvocation
}>

type PlannedRoute = Readonly<{ kind: "planned"; invocation: RemoteInvocation }> | Readonly<{ kind: "refused"; error: unknown }>

const plannedRoute = (proof: ManagedPhoneProof): PlannedRoute => {
  try {
    return { kind: "planned", invocation: proof.route() }
  } catch (error) {
    return { kind: "refused", error }
  }
}

const endpointPinned = (endpoint: ManagedPhoneEndpoint | undefined): boolean => endpoint !== undefined &&
  (endpoint.savedFingerprint !== undefined || endpoint.intent.route.kind === "recorded" && endpoint.intent.route.fingerprint !== undefined)

const memoize = <T>(work: () => Promise<T>): (() => Promise<T>) => {
  let running: Promise<T> | undefined
  return () => (running ??= work())
}

type CutoverStepName = "previous-build" | "move" | "promote" | "intent" | "unit" | "phone-retire" | "phone-files" | "phone-marker" | "phone-route" | "authority" | "start"
type NamedCutoverStep = Readonly<{ name: CutoverStepName; step: RemoteBatchStep }>
type PersistentCutover = Readonly<{
  root: string
  steps: readonly NamedCutoverStep[]
  phone: Readonly<{ kind: "none" }> | Readonly<{ kind: "proof"; route: PlannedRoute }>
}>
type CutoverRecords = ReadonlyMap<CutoverStepName, RemoteBatchRecord>
type CutoverAnswer =
  | Readonly<{ kind: "answered"; records: CutoverRecords }>
  | Readonly<{ kind: "lost"; failure: unknown; intentAbsent: boolean }>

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
  readonly cutoverFloor: string
  readonly bunVersion: string
  readonly localSocketPath: string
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
  /** Home-issued verifier loaded before persistent managed client admission;
   * absent when no home/key-phone authority exists. Never a phone door. */
  readonly readHomeGrantAuthority?: () => Promise<MachineGrantAuthority | undefined>
  /** Existing enrollment comes only from the home-owned endpoint ledger. */
  readonly readManagedPhoneEndpoint?: () => Promise<ManagedPhoneEndpoint | undefined>
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly now: () => number
  /** Draws every transaction, lock and staging token. */
  readonly randomId: () => string
  readonly label?: string
  readonly downgradeChoice?: DowngradeChoice
  readonly openUpdateHold?: typeof openRemoteForcedUpdateHold
  readonly timers: Timers
  readonly log?: Pick<DaemonLog, "info" | "warn" | "error">
  readonly converging: (convergence: Convergence) => void
  readonly leaseOpen: () => boolean
}): RemoteDaemonProvisioner => {
  const sleep = options.sleep ?? Bun.sleep
  const now = options.now
  const mintToken = (): string => {
    const token = options.randomId().replaceAll("-", "")
    if (!/^[0-9a-f]{32}$/.test(token)) throw new Error("The injected random id is not a 128-bit hex id.")
    return token
  }
  const log = options.log ?? daemonLog
  const label = options.label ?? options.connection.host
  let adoptedSkew: BuildSkew | undefined
  let deploying: Promise<RemoteDaemonChannel> | undefined
  type Attempt = {
    outcome?: { readonly error: unknown } | { readonly channel: RemoteDaemonChannel }
  }
  let attempt: Attempt | undefined
  let stopping: Promise<void> | undefined
  let stopped = false
  let retainedMaintenanceFailure: unknown
  let managedPersistent: ManagedPersistentSnapshot | undefined
  let lifetimeAbort = new AbortController()
  let deployCancelled = false
  const stoppedCancellation = new StoppedCancellation()
  const raceLifetimeFirstOutcome = async <T>(
    operation: () => Promise<T>,
  ): Promise<T> => {
    const lifetime = lifetimeAbort.signal
    if (lifetime.aborted) throw stoppedCancellation
    let stopWait!: () => void
    const stoppedOperation = new Promise<never>((_resolve, reject) => {
      stopWait = () => reject(stoppedCancellation)
      lifetime.addEventListener("abort", stopWait, { once: true })
    })
    try {
      return await Promise.race([operation(), stoppedOperation])
    } finally {
      lifetime.removeEventListener("abort", stopWait)
    }
  }
  const raceLifetime = async <T>(operation: () => Promise<T>): Promise<T> => {
    const lifetime = lifetimeAbort.signal
    const value = await raceLifetimeFirstOutcome(operation)
    if (lifetime.aborted) throw stoppedCancellation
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
  const reconnectManagedPersistent = async (prepared: ManagedPersistentSnapshot): Promise<RemoteDaemonChannel | undefined> => {
    try {
      await raceLifetime(() => options.connection.ensureMaster(lifetimeAbort.signal))
      await provePersistentRemoteDaemonAdoption({
        service: prepared.service,
        expectedActiveIdentity: prepared.activeIdentity,
        expectedHealth: {
          buildId: options.buildId,
          generation: deriveArtifactGeneration(
            prepared.activeIdentity.runtimeDigest,
            prepared.activeIdentity.bundleDigest,
          ),
        },
      }, directRunRemote)
      if (managedPersistent !== prepared) throw unavailable(options.connection.id)
      return forwardDaemon(prepared.service.daemon.socket.path)
    } catch (error) {
      if (isStoppedCancellation(error) || error instanceof MachineUnavailable) throw error
      return undefined
    }
  }

  const downgrades = createRemoteDowngrade({
    buildId: options.buildId,
    cutoverFloor: options.cutoverFloor,
    label,
    choice: options.downgradeChoice,
    log,
    run: (argv) => runRemote(argv),
    unavailable: () => unavailable(options.connection.id),
    converging: options.converging,
  })
  const judgeRemoteBuild = async (
    downgrade: DowngradeAttempt,
    remoteBuildId: string,
  ): Promise<"newer" | "converge"> => {
    const verdict = await downgrade.judge(remoteBuildId)
    if (verdict.kind === "converge") return "converge"
    adoptedSkew = verdict.skew
    return "newer"
  }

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
    probed: string,
    lastAnswer: string,
  ): Promise<never> => {
    const tail = await remoteLogTail(stateDirectory)
    const seen = `Probed ${probed}. Last answer: ${lastAnswer}.`
    const detail =
      `${what} did not become ready within ${Math.round(timeoutMs / 1000)} s. ` +
      `${seen} Remote daemon log tail:\n${tail}`
    log.error(
      `The remote Tend daemon on "${options.connection.id}" did not become ready within ${Math.round(timeoutMs / 1000)} s.`,
      `${seen}\n${tail}`,
    )
    throw new RemoteDaemonNotReady({ machineId: options.connection.id, detail })
  }

  const requireSuccess = async (
    argv: readonly string[],
    runOptions?: Parameters<SshConnection["runRemote"]>[1],
  ): Promise<void> => {
    const answer = await runRemote(argv, runOptions)
    if (answer.exitCode !== 0) throw unavailable(options.connection.id, undefined, refusedCommand(argv, answer))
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
    downgrade: DowngradeAttempt,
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
      return (await judgeRemoteBuild(downgrade, identity.buildId)) === "newer"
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

  const awaitStarted = async (
    socketPath: string,
    stateDirectory: string,
  ): Promise<void> => {
    const backoff = startPollBackoff()
    const deadline = now() + REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS
    let lastAnswer = "none"
    for (;;) {
      const answer = await runRemote(remoteDaemonHealthCommand(socketPath))
      lastAnswer = describeHealthAnswer(answer)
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
    return readinessFailure(
      "The started daemon",
      REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS,
      stateDirectory,
      "/v1/health",
      lastAnswer,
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
    const startedAt = now()
    let lastFailure: unknown
    let boundMs = timeoutMs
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
      boundMs = lastFailure instanceof PersistentRemoteDaemonAdoptionFailure && lastFailure.daemonBusy
        ? Math.max(timeoutMs, REMOTE_BUSY_READINESS_TIMEOUT_MS)
        : timeoutMs
      if (now() - startedAt >= boundMs) break
      await sleep(backoff.next())
    }
    if (isStoppedCancellation(lastFailure)) throw lastFailure
    return readinessFailure(
      "The persistent service",
      boundMs,
      service.daemon.stateDirectory,
      "the systemd unit, its process and active generation, and /v1/health",
      lastFailure instanceof PersistentRemoteDaemonAdoptionFailure
        ? lastFailure.saw
        : lastFailure instanceof Error ? lastFailure.message : String(lastFailure),
    )
  }

  const restorePersistentGeneration = async <T>(input: Readonly<{
    service: RemoteUserServicePlan
    previousPath: string
    rejectedPath: string
    ownerUid: string
    previousIdentity: ActiveGenerationIdentity
    candidateIdentity: ActiveGenerationIdentity
    previousBuild: PreviousBuild
    serviceAlreadyStopped?: boolean
    proveRestored(): Promise<T>
  }>): Promise<T> => {
    if (
      input.previousBuild.kind !== "recorded" ||
      isBelowFloor(input.previousBuild.buildId, options.cutoverFloor)
    ) {
      throw unavailable(options.connection.id)
    }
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
    await requireSuccess([
      "sh",
      "-c",
      CLEAR_PREVIOUS_BUILD,
      "tend-previous-build-clear",
      daemon.root,
      input.ownerUid,
      input.previousPath,
    ])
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
    const inspected = await runRemote([
      "sh",
      "-c",
      INSPECT_LONE_PREVIOUS_BUILD,
      "tend-recovery-previous-inspect",
      plan.root,
      remoteUid,
    ])
    const inspection = decodeLonePreviousBuild(inspected)
    if (inspection === undefined) throw unavailable(options.connection.id)
    const restoreArgument =
      inspection.kind === "lone-previous" &&
      inspection.build.kind === "recorded" &&
      !isBelowFloor(inspection.build.buildId, options.cutoverFloor)
        ? `restore:${inspection.name}:${inspection.build.buildId}`
        : "skip"
    const answer = await runRemote([
      "sh",
      "-c",
      RECOVER_TRANSACTION_STATE,
      "tend-recover",
      plan.root,
      remoteUid,
      HOLD_TRANSACTION_LOCK,
      plan.provision.gatePath,
      restoreArgument,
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
    mintToken().slice(0, 16)

  const generationSuffix = (): string =>
    `${now().toString(16).padStart(12, "0")}${stageSuffix().slice(0, 4)}`

  const stopHolder = createSshProcessRetirer(sleep)
  const transactionLockPublicationPolls = 50
  const transactionLockPublicationIntervalMs = 20

  type TransactionLockState = "mine" | "busy" | "stale" | "unproven" | "missing"

  const lockRefused = (why: string): Error =>
    unavailable(options.connection.id, "refused", new Error(`The deploy could not take the machine's provision lock: ${why}.`))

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
        ? exactLine(answer.stdout, /^(mine|busy|stale|unproven|missing)$/)
        : undefined
    if (
      state !== "mine" &&
      state !== "busy" &&
      state !== "stale" &&
      state !== "unproven" &&
      state !== "missing"
    ) {
      const residue = await describeLegacyFenceResidue(execute, { root: plan.root, uid: remoteUid })
      throw unavailable(options.connection.id, "refused", new Error(
        `The provision lock at ${plan.provision.lockPath} is not in a state Tend can read: its gate at ${plan.provision.gatePath} is not the exact empty gate a deploy locks, or the lock beside it is malformed.${residue}`))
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
    let lastStanding: TransactionLockState = "missing"
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (lifetimeAbort.signal.aborted) throw stoppedCancellation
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
      try {
        for (let poll = 0; poll < transactionLockPublicationPolls; poll += 1) {
          const standing = await inspectTransactionLock(plan, remoteUid, token)
          lastStanding = standing
          if (standing === "mine") {
            return holder
          }
          if (standing === "unproven") {
            throw lockRefused("the lock names the holder Tend started, but that holder cannot prove its identity in /proc: its user or exact argv differs, or it is gone, killed before its cleanup or its pid reused")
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
        throw lockRefused(`the lock holder never published the machine's provision lock within ${transactionLockPublicationPolls * transactionLockPublicationIntervalMs} ms`)
      }
      if (retryAfter > 0) await sleep(retryAfter)
    }
    throw lockRefused(lastStanding === "busy"
      ? "another holder kept the machine's provision lock through 50 attempts"
      : "a stale lock was recovered on each of 50 attempts and the lock was never taken")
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

    if (standing === "stale" || standing === "unproven") {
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

  const fenceRefused = (detail: Error): Error => unavailable(options.connection.id, "refused", detail)

  const lockIdentity = (plan: RemoteDaemonPlan, remoteUid: string, token: string) => ({
    root: plan.root,
    lockPath: plan.provision.lockPath,
    gatePath: plan.provision.gatePath,
    uid: remoteUid,
    token,
  })

  const legacyFenceStanding = (legacy: RemoteDaemonPlan, persistent: RemoteDaemonPlan, remoteUid: string) =>
    standingLegacyFence({
      fence: lockIdentity(legacy, remoteUid, mintToken()),
      persistentGatePath: persistent.provision.gatePath,
      execute: directRunRemote,
      refused: fenceRefused,
    })

  const releaseLegacyHolder = (
    legacy: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
    holder: SshCustodyProcess,
  ): Promise<void> =>
    releaseSealingLegacyHolder({
      fence: lockIdentity(legacy, remoteUid, token),
      execute: custodyRunRemote,
      releaseUnsealed: () => releaseTransactionLock(legacy, remoteUid, token, holder),
      stopHolder: () => stopHolder(holder),
      sleep,
      cleanupPolls: transactionLockPublicationPolls,
      cleanupIntervalMs: transactionLockPublicationIntervalMs,
      refused: fenceRefused,
    })

  const holderTarget = (
    plan: RemoteDaemonPlan,
    remoteUid: string,
    token: string,
    release: (holder: SshCustodyProcess) => Promise<void>,
  ) => ({
    identity: lockIdentity(plan, remoteUid, token),
    acquire: async () => {
      const holder = await acquireTransactionLock(plan, remoteUid, token)
      return { exited: holder.exited, release: () => release(holder) }
    },
  })

  const runLeased = async (lease: Readonly<{ runRemote: SshConnection["runRemote"] }>, work: () => Promise<void>): Promise<void> => {
    runRemote = lease.runRemote
    try {
      await work()
    } finally {
      runRemote = directRunRemote
    }
  }

  const sealedLegacyCutover = (
    legacy: RemoteDaemonPlan,
    persistent: RemoteDaemonPlan,
    remoteUid: string,
    work: () => Promise<void>,
  ): Promise<void> => {
    const legacyToken = mintToken()
    const persistentToken = mintToken()
    return withProvisionLockLease({
      targets: [
        holderTarget(legacy, remoteUid, legacyToken, holder => releaseLegacyHolder(legacy, remoteUid, legacyToken, holder)),
        holderTarget(persistent, remoteUid, persistentToken, holder => releaseTransactionLock(persistent, remoteUid, persistentToken, holder)),
      ],
      execute: directRunRemote,
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript: runCutoverTransactionCommand,
      lostError: () => unavailable(options.connection.id),
      isCancellation: isStoppedCancellation,
      failureMessage: "The persistent cutover failed.",
      operation: async (lease) => {
        await sealLegacyGate({
          fence: lockIdentity(legacy, remoteUid, legacyToken),
          persistentGatePath: persistent.provision.gatePath,
          sealThroughLease: argv => lease.runRemote(argv),
          execute: directRunRemote,
          isCancellation: isStoppedCancellation,
          refused: fenceRefused,
        })
        await runLeased(lease, work)
      },
    })
  }

  const retiredLegacyCutover = (
    persistent: RemoteDaemonPlan,
    remoteUid: string,
    work: () => Promise<void>,
  ): Promise<void> => {
    const token = mintToken()
    return withProvisionLockLease({
      targets: [holderTarget(persistent, remoteUid, token, holder => releaseTransactionLock(persistent, remoteUid, token, holder))],
      execute: directRunRemote,
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript: runTransactionCommand,
      lostError: () => unavailable(options.connection.id),
      isCancellation: isStoppedCancellation,
      failureMessage: "The persistent cutover failed.",
      operation: lease => runLeased(lease, work),
    })
  }

  const legacyPlanOf = (service: RemoteUserServicePlan, remoteUid: string): RemoteDaemonPlan =>
    createRemoteDaemonPlan({ remoteUid, machineId: options.connection.id, remoteRoot: service.daemon.runtimeDirectory })

  const sealStandingLegacyGate = async (service: RemoteUserServicePlan, remoteUid: string): Promise<void> => {
    const legacy = legacyPlanOf(service, remoteUid)
    let standing = await observeLegacyFence(directRunRemote, lockIdentity(legacy, remoteUid, mintToken()))
    if (standing === undefined) {
      /* Leftovers beside a sealed or missing gate are inert to persistent
       * authority; only an empty gate still needs this client's seal. */
      const gate = await directRunRemote(["sh", "-c", INSPECT_TRANSACTION_GATE, "tend-gate-inspect", legacy.provision.gatePath, remoteUid])
      if (gate.exitCode === 0) standing = await legacyFenceStanding(legacy, service.daemon, remoteUid)
    }
    if (standing !== "legacy-v1") return
    await sealedLegacyCutover(legacy, service.daemon, remoteUid, async () => {})
  }

  /* A pending cutover's candidate and, once sealed, its retired fence were
   * proven for the build that started it; D035 never re-sources them. */
  const pendingCutoverRefusal = async (service: RemoteUserServicePlan, remoteUid: string, generation: string): Promise<Error> => {
    const read = await directRunRemote(managedFreshIntentReadCommand(service, remoteUid))
    const pending = read.exitCode === 0
      ? managedFreshIntentGeneration(read.stdout, { ownerUid: remoteUid, machineId: options.connection.id })
      : undefined
    if (pending === undefined || pending === generation) {
      return unavailable(options.connection.id, "refused", new Error("The managed fresh cutover intent is missing its exact owner or expected content."))
    }
    const health = await directRunRemote(remoteDaemonHealthCommand(service.daemon.socket.path))
    const standing = health.exitCode === 0 ? decodeRemoteDaemonHealthIdentity(health) : undefined
    const starter = standing?.artifactGeneration === pending ? `Tend ${standing.buildId}` : "another Tend build"
    return unavailable(options.connection.id, "refused", new Error(
      `This machine's pending managed cutover was started by ${starter} (artifacts ${pending.slice(0, 12)}); this is Tend ${options.buildId} (artifacts ${generation.slice(0, 12)}). ` +
      "Tend does not carry a pending cutover to another build: its persistent candidate, and once sealed its retired legacy fence, were proven for the starting build's artifacts. " +
      `Run ${starter === "another Tend build" ? "the build that started it" : starter} once to finish the cutover; this build then upgrades the machine as usual.`,
    ))
  }

  const homeGrantAuthority = async (): Promise<MachineGrantAuthority | undefined> => {
    const authority = await options.readHomeGrantAuthority?.()
    if (authority !== undefined) {
      if (authority.machineId !== options.connection.id) throw unavailable(options.connection.id, "refused")
      encodeMachineGrantAuthority(authority)
    }
    return authority
  }
  const inspectGrantAuthority = async (service: RemoteUserServicePlan, authority: MachineGrantAuthority,
    execute: SshConnection["runRemote"]): Promise<"missing" | "matching"> => {
    const result = await execute(inspectPrivateRemoteFileCommand({
      path: machineGrantAuthorityPath(service.daemon.root), ownerUid: service.owner.uid,
      contents: encodeMachineGrantAuthority(authority),
    }))
    if (result.exitCode !== 0 || !/^(missing|matching)-v1\n$/.test(result.stdout)) {
      throw unavailable(options.connection.id, "refused", new Error("The existing machine grant authority was refused."))
    }
    return result.stdout === "matching-v1\n" ? "matching" : "missing"
  }
  const grantAuthorityPublication = (service: RemoteUserServicePlan, authority: MachineGrantAuthority) =>
    publishPrivateRemoteFileCommand({
      path: machineGrantAuthorityPath(service.daemon.root), ownerUid: service.owner.uid,
      contents: encodeMachineGrantAuthority(authority), token: mintToken(),
    })
  const grantAuthorityRefused = () =>
    unavailable(options.connection.id, "refused", new Error("The machine grant authority could not be staged."))
  const publishGrantAuthority = async (service: RemoteUserServicePlan, authority: MachineGrantAuthority,
    execute: SshConnection["runRemote"]): Promise<void> => {
    const publication = grantAuthorityPublication(service, authority)
    const result = await execute(publication.argv, { stdin: publication.stdin })
    if (result.exitCode !== 0) throw grantAuthorityRefused()
  }
  const managedPhoneProof = (service: RemoteUserServicePlan, endpoint: ManagedPhoneEndpoint | undefined,
    installationId: string): ManagedPhoneProof => {
    if (endpoint !== undefined && (endpoint.intent.machineId !== options.connection.id ||
        endpoint.intent.installationId !== installationId)) {
      throw unavailable(options.connection.id, "refused", new Error("The machine phone enrollment names another authority."))
    }
    const files = managedPhoneFilesCommand({ runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
      action: "prepare", gateway: "", relay: "", route: "" })
    const route = () => {
      if (endpoint === undefined || endpoint.intent.route.kind !== "recorded" || endpoint.intent.machineId !== options.connection.id ||
          (endpoint.savedFingerprint !== undefined && endpoint.intent.route.fingerprint !== undefined &&
            endpoint.savedFingerprint !== endpoint.intent.route.fingerprint)) {
        throw unavailable(options.connection.id, "refused", new Error("The standing machine phone route has no exact home authority."))
      }
      const recorded = endpoint.intent.route
      return existingMachinePhoneRouteProofCommand({ runtimePath: service.daemon.active.runtimePath,
        stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
        machineRouteId: recorded.machineRouteId, relayUrl: endpoint.relayUrl,
        savedFingerprint: endpoint.savedFingerprint ?? recorded.fingerprint })
    }
    const retire = retirePreCutoverPhoneFilesCommand({ runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid })
    const marker = activationMarkerStandsCommand({ runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid })
    return { files, marker, retire, route }
  }
  const phoneRetirementRefused = () =>
    unavailable(options.connection.id, "refused", new Error("The pre-cutover phone files could not be retired."))
  const phoneRouteRefused = () =>
    unavailable(options.connection.id, "refused", new Error("The standing machine phone route custody was refused."))
  const proveManagedPhoneState = async (service: RemoteUserServicePlan, endpoint: ManagedPhoneEndpoint | undefined,
    execute: SshConnection["runRemote"], installationId: string): Promise<"inert" | "existing"> => {
    const proof = managedPhoneProof(service, endpoint, installationId)
    const retired = await execute(proof.retire)
    if (retired.exitCode !== 0 || !retiredPhoneFiles(retired.stdout)) throw phoneRetirementRefused()
    const absent = await execute(proof.files.argv, { stdin: proof.files.stdin })
    if (absent.exitCode === 0 && printsShape(absent.stdout, INERT_PHONE)) return "inert"
    const route = proof.route()
    const observed = await execute(route.argv, { stdin: route.stdin })
    if (observed.exitCode !== 0 || !printsShape(observed.stdout, EXISTING_PHONE_ROUTE)) throw phoneRouteRefused()
    return "existing"
  }
  const publishPhoneProbe = async (directory: string, ownerUid: string, descriptor: LinuxArtifactDescriptor,
    execute: SshConnection["runRemote"]): Promise<void> => {
    if (descriptor.phoneProbeBundle === undefined) return
    const phoneProbeBundle = await options.readPhoneProbeBundle?.()
    await publishPersistentPhoneProbeArtifact({ directory, descriptor, ownerUid,
      ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle }),
      token: mintToken,
      runRemote: (argv, callOptions) => execute(argv, callOptions),
    })
  }

  const planPersistentCutover = async (input: Readonly<{
    root: string
    launch: RemoteUserServicePlan
    writePreviousBuild: readonly string[]
    moveActiveToPrevious: readonly string[]
    promoteGeneration: readonly string[]
    markStartIntent: readonly string[]
    unitInstallation: RemoteInvocation | undefined
    requiredAuthority: MachineGrantAuthority | undefined
  }>): Promise<PersistentCutover> => {
    const required = (name: CutoverStepName, argv: readonly string[], stdin: string | undefined): NamedCutoverStep =>
      ({ name, step: { argv, stdin, passes: "exit-zero", whenRefused: "stop", runs: "always" } })
    const activation = [
      required("previous-build", input.writePreviousBuild, undefined),
      required("move", input.moveActiveToPrevious, undefined),
      required("promote", input.promoteGeneration, undefined),
      required("intent", input.markStartIntent, undefined),
      ...(input.unitInstallation === undefined ? [] : [required("unit", input.unitInstallation.argv, input.unitInstallation.stdin)]),
    ]
    const start = required("start", input.launch.lifecycle.start, undefined)
    const authority = input.requiredAuthority
    if (authority === undefined) return { root: input.root, steps: [...activation, start], phone: { kind: "none" } }
    const endpoint = await options.readManagedPhoneEndpoint?.()
    const proof = managedPhoneProof(input.launch, endpoint, authority.installationId)
    const route = plannedRoute(proof)
    const publication = grantAuthorityPublication(input.launch, authority)
    const marker: readonly NamedCutoverStep[] = endpointPinned(endpoint) ? [] : [{ name: "phone-marker", step: { argv: proof.marker,
      stdin: undefined, passes: { prints: MARKER_STANDING }, whenRefused: route.kind === "planned" ? "continue" : "stop", runs: "after-a-refusal" } }]
    return {
      root: input.root,
      steps: [
        ...activation,
        required("phone-retire", proof.retire, undefined),
        { name: "phone-files", step: { argv: proof.files.argv, stdin: proof.files.stdin,
          passes: { prints: INERT_PHONE }, whenRefused: marker.length > 0 || route.kind === "planned" ? "continue" : "stop", runs: "always" } },
        ...marker,
        ...(route.kind === "planned"
          ? [{ name: "phone-route" as const, step: { argv: route.invocation.argv, stdin: route.invocation.stdin,
              passes: { prints: EXISTING_PHONE_ROUTE }, whenRefused: "stop" as const, runs: "after-a-refusal" as const } }]
          : []),
        required("authority", publication.argv, publication.stdin),
        start,
      ],
      phone: { kind: "proof", route },
    }
  }
  const awaitCutoverExit = async (root: string): Promise<void> => {
    const waited = await runRemote(["flock", "-w", String(CUTOVER_EXIT_WAIT_S), root, "true"], { timeoutMs: CUTOVER_EXIT_WAIT_TIMEOUT_MS })
    if (waited.exitCode !== 0) throw unavailable(options.connection.id, undefined, new Error("The cut-over batch could not be proved to have exited."))
  }
  const answerPersistentCutover = async (
    cutover: PersistentCutover,
    intentProvedAbsent: () => Promise<boolean>,
  ): Promise<CutoverAnswer> => {
    try {
      const records = await runRemoteBatch((argv, runOptions) => runRemote([
        "flock", "-n", "-o", cutover.root, "timeout", "-k", String(CUTOVER_KILL_GRACE_S), String(CUTOVER_REMOTE_LIMIT_S), ...argv,
      ], runOptions), cutover.steps.map(({ step }) => step), CUTOVER_TIMEOUT_MS)
      return { kind: "answered", records: new Map(records.map((record, index) => [cutover.steps[index]!.name, record])) }
    } catch (failure) {
      if (isStoppedCancellation(failure)) return { kind: "lost", failure, intentAbsent: false }
      try {
        await awaitCutoverExit(cutover.root)
        return { kind: "lost", failure, intentAbsent: await intentProvedAbsent() }
      } catch (custodyFailure) {
        if (isStoppedCancellation(custodyFailure)) return { kind: "lost", failure: custodyFailure, intentAbsent: false }
        return { kind: "lost", intentAbsent: false,
          failure: new AggregateError([failure, custodyFailure], "The cut-over did not answer and its start intent could not be read.") }
      }
    }
  }
  const requireCutoverStep = (records: CutoverRecords, name: CutoverStepName): void => {
    const record = records.get(name)
    if (record?.verdict === "passed") return
    const answered = record === undefined || record.verdict === "skipped" ? "did not run" : `exited ${record.exitCode}`
    throw unavailable(options.connection.id, undefined, new Error(`The cut-over step "${name}" ${answered}.`))
  }
  const requireCutoverActivation = (answer: CutoverAnswer, name: "previous-build" | "move" | "promote"): void => {
    if (answer.kind === "answered") requireCutoverStep(answer.records, name)
    else if (answer.intentAbsent) throw answer.failure
  }
  const requireCutoverAnswer = (answer: CutoverAnswer): CutoverRecords => {
    if (answer.kind === "lost") throw answer.failure
    return answer.records
  }

  const convergeDeployment = async (): Promise<RemoteDaemonChannel> => {
    adoptedSkew = undefined
    managedPersistent = undefined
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
          throw isMachineUnavailable(error, options.connection.id)
            ? error
            : unavailable(options.connection.id, "local", error)
        }
      })()
      return artifactProof
    }

    await raceLifetime(() => options.connection.ensureMaster())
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

    const requiredAuthority = await homeGrantAuthority()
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
          sealStandingLegacyGate: service => sealStandingLegacyGate(service, remoteUid),
        })
      } catch (error) {
        if (isStoppedCancellation(error) || error instanceof MachineUnavailable) throw error
        if (!(error instanceof CurrentClientProvisionFenceFailure)) throw unavailable(options.connection.id, undefined, error)
        const legacyRoot = createRemoteDaemonPlan({ remoteUid, machineId: options.connection.id }).root
        const residue = await describeLegacyFenceResidue(directRunRemote, { root: legacyRoot, uid: remoteUid })
        throw unavailable(options.connection.id, residue === "" ? undefined : "refused",
          residue === "" ? error : new Error(`${error.message}${residue}`, { cause: error }))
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
              throw await pendingCutoverRefusal(fence.service, remoteUid, desired.generation)
            }
          }
          if (fence.authority === "fresh" && !present) {
            const prepared = await directRunRemote(preparePersistentRemoteRootCommand({ daemon: fence.service.daemon, ownerUid: remoteUid }))
            if (prepared.exitCode !== 0) throw unavailable(options.connection.id, "refused", new Error("The managed installation root could not be prepared safely."))
            const publication = publishPrivateRemoteFileCommand({
              path: intent.path, ownerUid: remoteUid, contents: intent.text,
              token: mintToken(),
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
        let installedService: RemoteUserServicePlan
        try {
          installedService = await identifyInstalledUnit(fence.service, directRunRemote)
        } catch (error) {
          if (isStoppedCancellation(error)) throw error
          throw unavailable(options.connection.id, undefined, error)
        }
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
              service: installedService,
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
                installedService.daemon,
                remoteUid,
              ))
            ) {
              if (persistentIntentRecord !== undefined) {
                await clearManagedIntent(installedService, persistentIntentRecord)
              }
              if (requiredAuthority === undefined ||
                  await inspectGrantAuthority(installedService, requiredAuthority, directRunRemote) === "matching") {
                if (desired.descriptor.phoneProbeBundle === undefined) {
                  managedPersistent = { service: installedService, activeIdentity: desiredIdentity, artifactDescriptor: desired.descriptor }
                  return forwardDaemon(installedService.daemon.socket.path)
                }
                // A separately pinned probe is published only under the existing
                // provision lease, even when the daemon pair itself is current.
              }
            }
            persistentService = installedService
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            throw unavailable(options.connection.id)
          }
        }
        if (persistentService === undefined) {
          try {
            await observePersistentRemoteDaemon(installedService, directRunRemote)
            persistentService = installedService
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            try {
              await proveRemoteUserServicePrerequisites(
                installedService,
                directRunRemote,
              )
            } catch (prerequisiteError) {
              if (isStoppedCancellation(prerequisiteError)) {
                throw prerequisiteError
              }
              throw unavailable(options.connection.id, undefined, prerequisiteError)
            }
            try {
              await proveRemoteUserServiceQuiescent(
                installedService,
                directRunRemote,
              )
              persistentService = installedService
            } catch (quiescentError) {
              if (isStoppedCancellation(quiescentError)) throw quiescentError
              try {
                await proveRemoteUserServiceRestartBackoff(
                  installedService,
                  directRunRemote,
                )
                const custody = await observePersistentActiveCustody(
                  installedService.daemon,
                  remoteUid,
                  directRunRemote,
                )
                if (
                  (custody.startIntent === undefined &&
                    (custody.previous === undefined ||
                      !sameActiveGenerationIdentity(
                        custody.activeIdentity,
                        desiredIdentity,
                      )))
                ) {
                  throw unavailable(options.connection.id)
                }
                persistentService = installedService
              } catch (backoffError) {
                if (isStoppedCancellation(backoffError)) throw backoffError
                try {
                  const standing = await observePersistentRemoteDaemonStanding(
                    installedService,
                    directRunRemote,
                  )
                  if (
                    !sameActiveGenerationIdentity(
                      standing.activeIdentity,
                      desiredIdentity,
                    ) ||
                    !(await recoveryWouldMutate(
                      installedService.daemon,
                      remoteUid,
                    ))
                  ) {
                    throw unavailable(options.connection.id)
                  }
                  persistentService = installedService
                } catch (standingError) {
                  if (isStoppedCancellation(standingError)) throw standingError
                  throw unavailable(options.connection.id, undefined, error)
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
    const legacySealed = freshService !== undefined &&
      await legacyFenceStanding(daemonPlan, freshService.daemon, remoteUid) === "sealed-v1"
    if (!legacySealed && (await transactionGateState(gatePath, remoteUid)) === "missing") {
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
    const lockToken = mintToken()
    const intentUnitInstallation = (
      unit: StartIntentUnit,
      installed: RemoteUserServicePlan,
    ): Readonly<{ launch: RemoteUserServicePlan; installation: RemoteInvocation | undefined }> => {
      if (unit.kind === "unchanged") return { launch: installed, installation: undefined }
      const installedDigest = remoteUserServiceUnitIdentity(installed).digest
      const to = unitPlanOfDigest(installed.account, unit.toDigest)
      if (to === undefined) throw unavailable(options.connection.id)
      if (installedDigest === unit.toDigest) return { launch: installed, installation: undefined }
      if (installedDigest !== unit.fromDigest) throw unavailable(options.connection.id)
      const argv = remoteUserServiceInstallCommand(to, mintToken(), {
        replacing: installed.rung,
        reloadManager: true,
      })
      return { launch: to, installation: { argv, stdin: to.service.unitText } }
    }
    const settleIntentUnit = async (
      unit: StartIntentUnit,
      installed: RemoteUserServicePlan,
    ): Promise<RemoteUserServicePlan> => {
      const { launch, installation } = intentUnitInstallation(unit, installed)
      if (installation !== undefined) await requireSuccess(installation.argv, { stdin: installation.stdin })
      return launch
    }
    const planUnitMove = (
      installed: RemoteUserServicePlan,
      rollbackBuildId: string,
    ): RemoteUserServicePlan => {
      if (installed.rung === "current") return installed
      if (isBelowLaunchFloor(rollbackBuildId, "current")) {
        log.warn(
          `${label} keeps its ${installed.rung} unit: Tend ${rollbackBuildId}, the build it rolls back to, is older than ${unitRungNamed("current").launchFloor}, the oldest build that accepts the current unit's launch.`,
        )
        return installed
      }
      return createRemoteUserServicePlanAtRung(installed.account, "current")
    }
    const runLockedTransaction = async (lockSignal: AbortSignal, checkpoint: () => void): Promise<void> => {
      const downgrade = downgrades.attempt()
      const retireHeldDaemon = async (
        stop: () => Promise<void>,
        proveStillStanding?: () => Promise<void>,
      ): Promise<void> => {
        let updateHold: RemoteForcedUpdateHold | undefined
        try {
          checkpoint()
          await raceLifetime(() => options.connection.forward(options.localSocketPath, socketPath))
          checkpoint()
          updateHold = await (options.openUpdateHold ?? openRemoteForcedUpdateHold)(
            options.localSocketPath,
            AbortSignal.any([lockSignal, lifetimeAbort.signal]),
            options.timers,
            runtimeHoldFetch,
          )
          checkpoint()
          if (!updateHold.alive()) throw unavailable(options.connection.id)
          try {
            await stop()
          } catch (primaryFailure) {
            if (proveStillStanding !== undefined && updateHold.alive()) {
              try {
                await proveStillStanding()
              } catch (proofFailure) {
                throw new AggregateError(
                  [primaryFailure, proofFailure],
                  "The remote stop failed and the predecessor could not be proved standing.",
                )
              }
            }
            throw primaryFailure
          }
        } finally {
          await updateHold?.close()
        }
      }
      if (await recoveryWouldMutate(daemonPlan, remoteUid)) {
        await validateLocalArtifacts()
      }
      const activeState = await recoverTransactionState(daemonPlan, remoteUid)
      let initial: "missing" | "matching" | "mismatch" | "newer"
      const activePairDamaged = activeState !== "valid"
      let persistentPredecessor:
        | PersistentRemoteDaemonObservation
        | undefined
      let persistentLaunch: RemoteUserServicePlan | undefined
      if (persistentService !== undefined) {
        let launch: RemoteUserServicePlan = persistentService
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
            custody.startIntent ||
            custody.previous === undefined ||
            !sameActiveGenerationIdentity(
              custody.activeIdentity,
              desiredIdentity,
            )
          ) {
            throw unavailable(options.connection.id)
          }
          const rejected = `${root}/active.incoming-${generationSuffix()}`
          const recorded = await runRemote([
            "sh",
            "-c",
            READ_PREVIOUS_BUILD,
            "tend-previous-build-read",
            root,
            remoteUid,
            custody.previous.path,
          ])
          const previousBuild =
            recorded.exitCode === 0
              ? decodePreviousBuild(recorded.stdout)
              : undefined
          if (previousBuild === undefined) throw unavailable(options.connection.id)
          return restorePersistentGeneration({
            service: launch,
            previousPath: custody.previous.path,
            rejectedPath: rejected,
            ownerUid: remoteUid,
            previousIdentity: custody.previous.identity,
            candidateIdentity: desiredIdentity,
            previousBuild,
            serviceAlreadyStopped: !stopFirst,
            proveRestored: async () => {
              try {
                return await observePersistentRemoteDaemon(
                  launch,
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
              launch,
              runRemote,
            )
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            throw unavailable(options.connection.id)
          }
        }
        const resumeStartedCandidate = async (): Promise<PersistentRemoteDaemonObservation> => {
          const intent = custody.startIntent
          if (
            intent === undefined ||
            !sameActiveGenerationIdentity(custody.activeIdentity, intent.candidateIdentity)
          ) {
            throw unavailable(options.connection.id)
          }
          const quiescent = await proveRemoteUserServiceQuiescent(
            launch,
            runRemote,
          ).then(
            () => true,
            (error: unknown) => {
              if (isStoppedCancellation(error)) throw error
              return false
            },
          )
          if (!quiescent) {
            try {
              await proveRemoteUserServiceRestartBackoff(launch, runRemote)
            } catch (error) {
              if (isStoppedCancellation(error)) throw error
              throw unavailable(options.connection.id)
            }
            await requireSuccess(launch.lifecycle.stop)
            await proveRemoteUserServiceQuiescent(launch, runRemote)
          }
          await provePersistentPrerequisites()
          const current = await observePersistentActiveCustody(
            daemonPlan,
            remoteUid,
            runRemote,
          )
          if (
            current.startIntent?.line !== intent.line ||
            !sameActiveGenerationIdentity(current.activeIdentity, intent.candidateIdentity) ||
            (custody.previous === undefined
              ? current.previous !== undefined
              : current.previous?.path !== custody.previous.path ||
                !sameActiveGenerationIdentity(current.previous.identity, custody.previous.identity))
          ) {
            throw unavailable(options.connection.id)
          }
          custody = current
          launch = await settleIntentUnit(intent.unit, launch)
          await requireSuccess(launch.lifecycle.start)
          await awaitPersistentAdoption(launch, {
            activeIdentity: intent.candidateIdentity,
            health: {
              buildId: intent.buildId,
              generation: deriveArtifactGeneration(
                intent.candidateIdentity.runtimeDigest,
                intent.candidateIdentity.bundleDigest,
              ),
            },
          }, REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS)
          return observePersistentRemoteDaemon(launch, runRemote)
        }
        await provePersistentPrerequisites()
        let observed: PersistentRemoteDaemonObservation
        try {
          observed = await observePersistentRemoteDaemon(
            launch,
            runRemote,
          )
        } catch (healthError) {
          if (isStoppedCancellation(healthError)) throw healthError
          if (custody.startIntent) {
            observed = await resumeStartedCandidate()
          } else {
            const quiescent = await proveRemoteUserServiceQuiescent(
              launch,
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
                await requireSuccess(launch.lifecycle.start)
                observed = await observePersistentRemoteDaemon(
                  launch,
                  runRemote,
                )
              }
            } else {
              const restarting = await proveRemoteUserServiceRestartBackoff(
                launch,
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
                await requireSuccess(launch.lifecycle.stop)
                await proveRemoteUserServiceQuiescent(
                  launch,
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
                    launch,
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
        }

        if (custody.startIntent !== undefined) {
          const intent = custody.startIntent
          if (
            !sameActiveGenerationIdentity(observed.activeIdentity, intent.candidateIdentity) ||
            observed.health.buildId !== intent.buildId ||
            observed.health.generation !== intent.generation
          ) {
            throw unavailable(options.connection.id)
          }
          await awaitPersistentAdoption(launch, {
            activeIdentity: intent.candidateIdentity,
            health: {
              buildId: intent.buildId,
              generation: deriveArtifactGeneration(
                intent.candidateIdentity.runtimeDigest,
                intent.candidateIdentity.bundleDigest,
              ),
            },
          })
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
          await requireSuccess([
            "sh",
            "-c",
            CLEAR_PERSISTENT_CANDIDATE_START,
            "tend-active-start-intent-clear",
            root,
            remoteUid,
            intent.line,
          ])
          custody = await observePersistentActiveCustody(daemonPlan, remoteUid, runRemote)
        }

        if (
          sameActiveGenerationIdentity(
            observed.activeIdentity,
            desiredIdentity,
          )
        ) {
          try {
            await awaitPersistentAdoption(launch, {
              activeIdentity: desiredIdentity,
              health: {
                buildId: options.buildId,
                generation: desired.generation,
              },
            })
          } catch (error) {
            if (isStoppedCancellation(error)) throw error
            if (custody.startIntent) throw unavailable(options.connection.id)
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
          (await judgeRemoteBuild(downgrade, observed.health.buildId)) === "newer"
        ) {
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
          if (requiredAuthority !== undefined &&
              await inspectGrantAuthority(launch, requiredAuthority, runRemote) === "missing") {
            await retireHeldDaemon(async () => {
              await requireSuccess(launch.lifecycle.stop)
              await proveRemoteUserServiceQuiescent(launch, runRemote)
            }, async () => {
              const standing = await observePersistentRemoteDaemon(launch, runRemote)
              if (standing.mainPid !== observed.mainPid ||
                  !sameActiveGenerationIdentity(standing.activeIdentity, observed.activeIdentity)) throw unavailable(options.connection.id)
            })
            await proveManagedPhoneState(launch, await options.readManagedPhoneEndpoint?.(), runRemote, requiredAuthority.installationId)
            await publishGrantAuthority(launch, requiredAuthority, runRemote)
            await requireSuccess(launch.lifecycle.start)
            await awaitPersistentAdoption(launch, { activeIdentity: desiredIdentity,
              health: { buildId: options.buildId, generation: desired.generation } }, REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS)
          }
          await publishPhoneProbe(launch.daemon.active.directory, launch.owner.uid, desired.descriptor, runRemote)
          managedPersistent = { service: launch, activeIdentity: desiredIdentity, artifactDescriptor: desired.descriptor }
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
          persistentLaunch = launch
          initial = "mismatch"
        }
      } else {
        initial = await probe(
          daemonPlan,
          remoteUid,
          lockToken,
          downgrade,
          async () => {
            await validateLocalArtifacts()
          },
        )
      }
      if (initial === "newer") return
      if (activePairDamaged && initial !== "missing") {
        if (persistentService !== undefined) {
          throw unavailable(options.connection.id)
        }
        await validateLocalArtifacts()
        await retireHeldDaemon(() => requireSuccess([
          "sh",
          "-c",
          RETIRE_DAEMON_FOR_RECOVERY,
          "tend-retire-recovery",
          daemonPlan.socket.lockPath,
          remoteUid,
          "/proc",
          "kill",
          ...daemonPlan.process.argv,
        ]))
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

        await stageRuntime()
        await stageBundle()

        const activeDirectory = daemonPlan.active.directory
        const activeRuntimePath = daemonPlan.active.runtimePath
        const activeBundlePath = daemonPlan.active.bundlePath
        const activeManifestPath = daemonPlan.active.manifestPath
        const activeStage = `${root}/active.incoming-${generationSuffix()}`
        const previousActive = `${root}/active.previous-${generationSuffix()}`
        const moveActiveToPreviousCommand = [
          "sh",
          "-c",
          MOVE_ACTIVE_TO_PREVIOUS,
          "tend-active-move-previous",
          activeDirectory,
          previousActive,
          remoteUid,
        ]
        const promoteGenerationCommand = [
          "sh",
          "-c",
          PROMOTE_ACTIVE_GENERATION,
          "tend-active-promote",
          activeStage,
          activeDirectory,
          remoteUid,
          String(runtimeBytes),
          String(bundleBytes),
        ]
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
          moveActiveToPrevious: () => requireSuccess(moveActiveToPreviousCommand),
          promoteGeneration: () => requireSuccess(promoteGenerationCommand),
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
          persistentLaunch !== undefined &&
          persistentPredecessor !== undefined
        ) {
          const installed = persistentLaunch
          if (requiredAuthority !== undefined) await inspectGrantAuthority(installed, requiredAuthority, runRemote)
          await stageActivePairCandidate(activePair)
          await publishPhoneProbe(activeStage, remoteUid, (await readDesiredArtifact()).descriptor, runRemote)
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
          const launch = planUnitMove(installed, persistentPredecessor.health.buildId)
          const unitMove: StartIntentUnit =
            launch === installed
              ? { kind: "unchanged" }
              : {
                  kind: "moving",
                  fromDigest: remoteUserServiceUnitIdentity(installed).digest,
                  toDigest: remoteUserServiceUnitIdentity(launch).digest,
                }
          const startIntentLine = persistentStartIntentLine({
            buildId: options.buildId,
            generation: desiredAdoption.health.generation,
            candidateIdentity: desiredAdoption.activeIdentity,
            previous: {
              path: previousActive,
              identity: persistentPredecessor.activeIdentity,
            },
            unit: unitMove,
          })
          const cutover = await planPersistentCutover({
            root,
            launch,
            writePreviousBuild: [
              "sh",
              "-c",
              WRITE_PREVIOUS_BUILD,
              "tend-previous-build-write",
              root,
              remoteUid,
              previousActive,
              persistentPredecessor.health.buildId,
            ],
            moveActiveToPrevious: moveActiveToPreviousCommand,
            promoteGeneration: promoteGenerationCommand,
            markStartIntent: [
              "sh",
              "-c",
              MARK_PERSISTENT_CANDIDATE_START,
              "tend-active-start-intent-mark",
              root,
              remoteUid,
              previousActive,
              startIntentLine,
            ],
            unitInstallation: intentUnitInstallation(unitMove, installed).installation,
            requiredAuthority,
          })
          const restoreStateBeforeSlot = await downgrade.prepareDocument(daemonPlan.stateDirectory)
          await retireHeldDaemon(
            async () => {
              await requireSuccess(installed.lifecycle.stop)
              await proveRemoteUserServiceQuiescent(installed, runRemote)
            },
            async () => {
              const standing = await observePersistentRemoteDaemon(installed, runRemote)
              if (
                standing.mainPid !== persistentPredecessor.mainPid ||
                !sameActiveGenerationIdentity(standing.activeIdentity, persistentPredecessor.activeIdentity) ||
                standing.health.buildId !== persistentPredecessor.health.buildId ||
                standing.health.generation !== persistentPredecessor.health.generation
              ) throw unavailable(options.connection.id)
            },
          )
          await restoreStateBeforeSlot()
          const answerOnce = memoize(() => answerPersistentCutover(cutover, async () =>
            (await observePersistentActiveCustody(daemonPlan, remoteUid, runRemote)).startIntent === undefined))
          const activation = await runHealthCheckedActivePairActivation({
            moveActiveToPrevious: async () => {
              const answer = await answerOnce()
              requireCutoverActivation(answer, "previous-build")
              requireCutoverActivation(answer, "move")
            },
            promoteGeneration: async () => requireCutoverActivation(await answerOnce(), "promote"),
            markStartIntent: async () => {
              const answer = requireCutoverAnswer(await answerOnce())
              requireCutoverStep(answer, "intent")
              if (cutover.steps.some((step) => step.name === "unit")) requireCutoverStep(answer, "unit")
            },
            startCandidate: async () => {
              const answer = requireCutoverAnswer(await answerOnce())
              if (cutover.phone.kind === "proof") {
                const retired = answer.get("phone-retire")
                if (retired?.verdict !== "passed" || !retiredPhoneFiles(retired.stdout)) throw phoneRetirementRefused()
                if (answer.get("phone-files")?.verdict !== "passed" && answer.get("phone-marker")?.verdict !== "passed") {
                  if (cutover.phone.route.kind === "refused") throw cutover.phone.route.error
                  if (answer.get("phone-route")?.verdict !== "passed") throw phoneRouteRefused()
                }
                if (answer.get("authority")?.verdict !== "passed") throw grantAuthorityRefused()
              }
              requireCutoverStep(answer, "start")
            },
            proveCandidate: () =>
              awaitPersistentAdoption(
                launch,
                desiredAdoption,
                REMOTE_FIRST_RUN_READINESS_TIMEOUT_MS,
              ),
            rollbackCandidate: async () => {
              await restorePersistentGeneration({
                service: installed,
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
                previousBuild: {
                  kind: "recorded",
                  buildId: persistentPredecessor.health.buildId,
                },
                proveRestored: () =>
                  awaitPersistentAdoption(
                    installed,
                    persistentPredecessor,
                  ),
              })
            },
            cleanPrevious: async () => {
              await activePair.cleanPrevious()
              await requireSuccess([
                "sh",
                "-c",
                CLEAR_PREVIOUS_BUILD,
                "tend-previous-build-clear",
                root,
                remoteUid,
                previousActive,
              ])
              await requireSuccess([
                "sh",
                "-c",
                CLEAR_ORPHAN_PREVIOUS_BUILDS,
                "tend-previous-build-orphans",
                root,
                remoteUid,
              ])
              await requireSuccess([
                "sh",
                "-c",
                CLEAR_PERSISTENT_CANDIDATE_START,
                "tend-active-start-intent-clear",
                root,
                remoteUid,
                startIntentLine,
              ])
            },
          })
          managedPersistent = { service: launch, activeIdentity: desiredAdoption.activeIdentity,
            artifactDescriptor: (await readDesiredArtifact()).descriptor,
            ...(activation.maintenanceFailure === undefined ? {} : { needsRecovery: true as const }) }
          if (activation.maintenanceFailure !== undefined) {
            report(
              `[tend] remote active-generation cleanup failed on "${options.connection.id}":`,
              activation.maintenanceFailure,
            )
          }
        } else {
          if (initial === "mismatch") {
            const restoreStateBeforeSlot = await downgrade.prepareDocument(daemonPlan.stateDirectory)
            await retireHeldDaemon(() => requireSuccess([
              "sh",
              "-c",
              RETIRE_DAEMON,
              "tend-retire",
              daemonPlan.socket.lockPath,
              remoteUid,
              "/proc",
              "kill",
              ...daemonPlan.process.argv,
            ]))
            await restoreStateBeforeSlot()
          } else if (initial === "missing") {
            await (await downgrade.prepareDocument(daemonPlan.stateDirectory))()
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
          await runLockedTransaction(lease.signal, lease.checkpoint)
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
      await runManagedPersistentSetup({
        /* This one per-machine deployment promise owns the transient lease,
         * its release, and the later cutover before any client is forwarded. */
        convergeTransient: legacySealed ? async () => {} : convergeTransient,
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
            token: mintToken,
            runRemote: (argv, runOptions) => directRunRemote(argv, runOptions),
          })
          if (requiredAuthority !== undefined) await publishGrantAuthority(service, requiredAuthority, directRunRemote)
        },
        /* These are structural fences: the transient lease is already gone,
         * and no channel has been forwarded to the gateway or a station. */
        fenceUnpublishedClient: async () => {},
        unfenceUnpublishedClient: async () => {},
        releaseTransientConvergence: async () => {},
        cutover: work => legacySealed
          ? retiredLegacyCutover(service.daemon, remoteUid, work)
          : sealedLegacyCutover(daemonPlan, service.daemon, remoteUid, work),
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
              mintToken(),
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
      managedPersistent = { service, activeIdentity: expected.activeIdentity, artifactDescriptor: desired.descriptor }
    }
    return forwardDaemon(socketPath)
  }

  const scope = options.scope.child(beginShutdown)
  let stoppingAttempt: Attempt | undefined
  let deployFailing = false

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
    deploying: () => deploying !== undefined,
    cancelDeploy: () => {
      if (deploying === undefined || stopped) return
      deployCancelled = true
      lifetimeAbort.abort(stoppedCancellation)
    },
    deploy: function deploy(): Promise<RemoteDaemonChannel> {
      if (!scope.accepting) return Promise.reject(unavailable(options.connection.id))
      if (deploying !== undefined && deployCancelled) return deploying.then(() => deploy(), () => deploy())
      if (deploying !== undefined) return deploying
      if (options.leaseOpen()) return Promise.reject(unavailable(options.connection.id, "refused", new Error("Tend is switching builds.")))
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
        if (deployCancelled && !stopped) {
          deployCancelled = false
          lifetimeAbort = new AbortController()
        }
      }
      void running.then(clearDeployment, clearDeployment)
      const startedAt = now()
      scope.runFork(Effect.uninterruptible(Effect.promise(async () => {
        try {
          const prepared = managedPersistent
          const reconnected = prepared === undefined || prepared.needsRecovery === true
            ? undefined
            : await reconnectManagedPersistent(prepared)
          const channel = reconnected ?? await convergeDeployment()
          await downgrades.noteRemoteBuild(channel.skew?.remoteBuildId ?? options.buildId)
          log.info(`${reconnected === undefined ? "Deployed" : "Reconnected"} the Tend daemon to ${label} in ${now() - startedAt} ms.`)
          deployFailing = false
          current.outcome = { channel }
          completion.resolve(channel)
        } catch (error) {
          if (!deployFailing) log.info(`The Tend daemon deploy to ${label} stopped after ${now() - startedAt} ms.`)
          deployFailing = true
          current.outcome = { error }
          completion.reject(error)
        }
      })))
      return running
    },
    prepareManagedPhoneRecovery: () => {
      if (!scope.accepting || deploying !== undefined || options.remoteRoot !== undefined) return Promise.reject(unavailable(options.connection.id, "refused", new Error("Pending phone recovery waits while a deploy to this machine runs.")))
      const completion = Promise.withResolvers<ManagedPhoneRecoveryPreparation>()
      scope.runFork(Effect.uninterruptible(foreignPromise(async () => {
        try {
          await options.connection.ensureMaster(lifetimeAbort.signal)
          const system = await directRunRemote(["uname", "-s"])
          const uid = await directRunRemote(["id", "-u"])
          const remoteUid = uid.exitCode === 0 ? exactLine(uid.stdout, /^(0|[1-9][0-9]{0,9})$/) : undefined
          if (system.exitCode !== 0 || system.stdout !== "Linux\n" || remoteUid === undefined) throw unavailable(options.connection.id, "refused", new Error("The machine is not a Linux account Tend can read."))
          const home = await directRunRemote(["/bin/sh", "-c",
            'set -eu; [ "$#" = 1 ]; command -v getent >/dev/null; exec getent passwd "$1"',
            "tend-user-home-probe", remoteUid])
          const remoteHome = homeFromPasswdRecord(home, remoteUid)
          if (remoteHome === undefined) throw unavailable(options.connection.id, "refused", new Error("The machine account's home directory could not be read."))
          const fence = await prepareCurrentClientProvisionFence({ remoteUid, remoteHome, machineId: options.connection.id, runRemote: directRunRemote,
            sealStandingLegacyGate: service => sealStandingLegacyGate(service, remoteUid) })
          if (fence.authority !== "persistent") throw unavailable(options.connection.id, "refused", new Error("The machine does not run Tend's persistent service."))
          const service = await identifyInstalledUnit(fence.service, directRunRemote)
          const token = mintToken()
          const prepared = await withProvisionLockLease({ targets: [{
            identity: { root: service.daemon.root, lockPath: service.daemon.provision.lockPath,
              gatePath: service.daemon.provision.gatePath, uid: remoteUid, token },
            acquire: async () => {
              const holder = await acquireTransactionLock(service.daemon, remoteUid, token)
              return { exited: holder.exited, release: () => releaseTransactionLock(service.daemon, remoteUid, token, holder) }
            },
          }], execute: directRunRemote, holderScript: HOLD_TRANSACTION_LOCK, runnerScript: runTransactionCommand,
            lostError: () => unavailable(options.connection.id), isCancellation: isStoppedCancellation,
            failureMessage: "Managed phone recovery proof failed.", operation: async lease => {
              const desired = await readDesiredArtifact()
              const authority = await homeGrantAuthority()
              if (authority === undefined || await inspectGrantAuthority(service, authority, lease.runRemote) !== "matching") throw unavailable(options.connection.id, "refused", new Error("The machine's grant verifier is not this home's."))
              await proveRemoteUserServicePrerequisites(service, lease.runRemote)
              const custody = await observePersistentActiveCustody(service.daemon, remoteUid, lease.runRemote)
              if (custody.startIntent !== undefined || custody.previous !== undefined) throw unavailable(options.connection.id, "refused", new Error("The machine's active generation is mid-change."))
              const activeIdentity = custody.activeIdentity
              let standing: Awaited<ReturnType<typeof observePersistentRemoteDaemon>> | undefined
              try { standing = await observePersistentRemoteDaemon(service, lease.runRemote) }
              catch (error) {
                if (isStoppedCancellation(error)) throw error
                await proveRemoteUserServiceQuiescent(service, lease.runRemote)
              }
              if (standing !== undefined && !sameActiveGenerationIdentity(standing.activeIdentity, activeIdentity)) throw unavailable(options.connection.id, "refused", new Error("The running daemon is not the machine's active generation."))
              const endpoint = await options.readManagedPhoneEndpoint?.()
              if (endpoint === undefined || endpoint.intent.machineId !== options.connection.id ||
                  endpoint.intent.installationId !== authority.installationId) throw unavailable(options.connection.id, "refused", new Error("This home has no phone route recorded for the machine."))
              const marker = await lease.runRemote(managedPhoneRecoveryReadCommand(service))
              if (marker.exitCode !== 0) throw unavailable(options.connection.id, "refused", new Error("The machine's phone activation marker could not be read."))
              const markerPresent = marker.stdout !== "missing-v1\n"
              if (markerPresent) {
                if (!marker.stdout.startsWith("present-v1\n")) throw unavailable(options.connection.id, "refused", new Error("The machine's phone activation marker could not be read."))
                const document = decodeManagedPhoneActivationIntent(marker.stdout.slice("present-v1\n".length))
                if (document.machineId !== options.connection.id || document.ownerUid !== service.owner.uid ||
                    document.installationId !== authority.installationId) throw unavailable(options.connection.id, "refused", new Error("The machine's phone activation marker belongs to another machine or home."))
                if (endpoint.intent.route.kind === "recorded") {
                  if (endpoint.intent.route.fingerprint !== undefined) throw unavailable(options.connection.id, "refused",
                    new Error("A pinned activation marker remains fenced for exact forward recovery."))
                  const read = await lease.runRemote(recoveryEndpointKeyCommand({
                    runtimePath: service.daemon.active.runtimePath, stateDirectory: service.daemon.stateDirectory,
                    ownerUid: service.owner.uid, machineId: options.connection.id, installationId: authority.installationId,
                  }))
                  if (!recoveryEndpointKeyAgrees(read, endpoint.intent.route.machineRouteId)) throw unavailable(options.connection.id, "refused",
                    new Error("The machine's endpoint key does not name the pending phone route."))
                }
              }
              lease.checkpoint()
              return { service, activeIdentity, desiredDescriptor: desired.descriptor, marker: markerPresent ? "present" as const : "missing" as const }
            },
          })
          completion.resolve(prepared)
        } catch (error) { completion.reject(error) }
      }, "settled")))
      return completion.promise
    },
    prepareManagedPhone: () => {
      const prepared = managedPersistent
      if (!scope.accepting || deploying !== undefined || prepared === undefined || options.remoteRoot !== undefined) {
        return Promise.reject(unavailable(options.connection.id, "refused", new Error("The managed persistent phone preparation is unavailable.")))
      }
      const completion = Promise.withResolvers<ManagedPersistentPhonePreparation>()
      scope.runFork(Effect.uninterruptible(foreignPromise(async () => {
        try {
          const authority = await homeGrantAuthority()
          if (authority === undefined || await inspectGrantAuthority(prepared.service, authority, directRunRemote) !== "matching") {
            throw unavailable(options.connection.id, "refused", new Error("The managed machine grant verifier has not been adopted."))
          }
          await provePersistentRemoteDaemonAdoption({ service: prepared.service,
            expectedActiveIdentity: prepared.activeIdentity,
            expectedHealth: { buildId: options.buildId, generation: deriveArtifactGeneration(
              prepared.activeIdentity.runtimeDigest, prepared.activeIdentity.bundleDigest) },
          }, directRunRemote)
          const endpoint = await options.readManagedPhoneEndpoint?.()
          if (endpoint !== undefined && endpoint.intent.installationId !== authority.installationId) {
            throw unavailable(options.connection.id, "refused")
          }
          const phoneState = await proveManagedPhoneState(prepared.service, endpoint, directRunRemote, authority.installationId)
          const latestAuthority = await homeGrantAuthority()
          const latestEndpoint = await options.readManagedPhoneEndpoint?.()
          if (latestAuthority === undefined || encodeMachineGrantAuthority(latestAuthority) !== encodeMachineGrantAuthority(authority) ||
              JSON.stringify(latestEndpoint) !== JSON.stringify(endpoint) || !scope.accepting ||
              deploying !== undefined || managedPersistent !== prepared) throw unavailable(options.connection.id, "refused")
          completion.resolve({ ...prepared, phoneState })
        } catch (error) { completion.reject(error) }
      }, "settled")))
      return completion.promise
    },
    stop,
  }
}

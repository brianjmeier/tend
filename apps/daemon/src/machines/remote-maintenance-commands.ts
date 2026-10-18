
import { createHash } from "node:crypto"

import { isRouteId } from "../../../../packages/protocol/src/route-relay-wire"
import type { LinuxArtifactDescriptor } from "./artifact-generation"
import { EXACT_ACTIVE_REMOTE_DAEMON_PROCESS } from "./remote-daemon-process-identity"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"

const PREPARE_PERSISTENT_ROOT = `
set -eu
set -f
root=$1
gate=$2
owner_uid=$3
[ "$gate" = "$root/provision.gate" ]
case "$owner_uid" in (*[!0-9]*|'') exit 1;; esac

file_uid() { stat -c %u "$1"; }
file_mode() { stat -c %a "$1"; }
file_links() { stat -c %h "$1"; }
missing() { [ ! -e "$1" ] && [ ! -L "$1" ]; }

if missing "$root"; then
  umask 077
  mkdir -p -- "$root"
  chmod 700 -- "$root"
fi
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(file_uid "$root")" = "$owner_uid" ]
[ "$(file_mode "$root")" = 700 ]
if missing "$gate"; then
  umask 077
  ( set -C; : > "$gate" )
  chmod 600 -- "$gate"
  sync -f "$gate"
  sync -f "$root"
fi
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(file_uid "$gate")" = "$owner_uid" ]
[ "$(file_mode "$gate")" = 600 ]
[ "$(file_links "$gate")" = 1 ]
[ "$(stat -c %s "$gate")" = 0 ]
`

export const preparePersistentRemoteRootCommand = (input: {
  readonly daemon: RemoteDaemonPlan
  readonly ownerUid: string
}): readonly string[] => [
  "/bin/sh",
  "-c",
  PREPARE_PERSISTENT_ROOT,
  "tend-maintenance-prepare-persistent-root",
  input.daemon.root,
  input.daemon.provision.gatePath,
  input.ownerUid,
]

const RUN_WITH_PERSISTENT_GATE = `
set -eu
set -f
root=$1
gate=$2
owner_uid=$3
shift 3
[ "$#" -gt 0 ]
[ "$gate" = "$root/provision.gate" ]
[ -d "$root" ]
[ ! -L "$root" ]
[ "$(stat -c %u "$root")" = "$owner_uid" ]
[ "$(stat -c %a "$root")" = 700 ]
[ -f "$gate" ]
[ ! -L "$gate" ]
[ "$(stat -c %u "$gate")" = "$owner_uid" ]
[ "$(stat -c %a "$gate")" = 600 ]
[ "$(stat -c %h "$gate")" = 1 ]
[ "$(stat -c %s "$gate")" = 0 ]
exec 8<"$gate"
flock -x 8
[ "/proc/$$/fd/8" -ef "$gate" ]
[ "$(stat -c %h "$gate")" = 1 ]
[ "$(stat -c %s "$gate")" = 0 ]
exec "$@"
`

export const withPersistentRemoteGate = (input: {
  readonly daemon: RemoteDaemonPlan
  readonly ownerUid: string
  readonly argv: readonly string[]
}): readonly string[] => [
  "/bin/sh",
  "-c",
  RUN_WITH_PERSISTENT_GATE,
  "tend-maintenance-persistent-gate",
  input.daemon.root,
  input.daemon.provision.gatePath,
  input.ownerUid,
  ...input.argv,
]

const STOP_LEGACY_DAEMON = `
set -eu
set -f
lock=$1
socket=$2
expected_uid=$3
proc_root=$4
shift 4
[ "$#" -gt 1 ]
runtime=$1

file_uid() { stat -c %u "$1"; }
file_mode() { stat -c %a "$1"; }
file_links() { stat -c %h "$1"; }
file_size() { stat -c %s "$1"; }

if [ ! -e "$lock" ] && [ ! -L "$lock" ] && [ ! -e "$socket" ] && [ ! -L "$socket" ]; then
  exit 0
fi
[ -f "$lock" ]
[ ! -L "$lock" ]
[ "$(file_uid "$lock")" = "$expected_uid" ]
[ "$(file_mode "$lock")" = 600 ]
[ "$(file_links "$lock")" = 1 ]
[ "$(file_size "$lock")" -le 128 ]
pair=$(sed -n 's/^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$/\\1 \\2/p' "$lock")
[ -n "$pair" ]
set -- $pair "$@"
pid=$1
lock_uid=$2
shift 2
[ "$lock_uid" = "$expected_uid" ]
expected_lock=$(printf '{"version":1,"pid":%s,"uid":%s}' "$pid" "$lock_uid")
[ "$(file_size "$lock")" = "\${#expected_lock}" ]
[ "$(cat "$lock")" = "$expected_lock" ]
${EXACT_ACTIVE_REMOTE_DAEMON_PROCESS}
process_is_exact "$@"
kill -TERM "$pid"
attempt=0
while process_is_exact "$@" && [ "$attempt" -lt 200 ]; do
  sleep 0.05
  attempt=$((attempt + 1))
done
! process_is_exact "$@"
attempt=0
while { [ -e "$lock" ] || [ -L "$lock" ] || [ -e "$socket" ] || [ -L "$socket" ]; } && [ "$attempt" -lt 100 ]; do
  sleep 0.05
  attempt=$((attempt + 1))
done
[ ! -e "$lock" ]
[ ! -L "$lock" ]
[ ! -e "$socket" ]
[ ! -L "$socket" ]
`

export const stopLegacyRemoteDaemonCommand = (input: {
  readonly daemon: RemoteDaemonPlan
  readonly ownerUid: string
}): readonly string[] => [
  "/bin/sh",
  "-c",
  STOP_LEGACY_DAEMON,
  "tend-maintenance-stop-legacy",
  input.daemon.socket.lockPath,
  input.daemon.socket.path,
  input.ownerUid,
  "/proc",
  ...input.daemon.process.argv,
]

const PUBLISH_ACTIVE_GENERATION = `
set -eu
set -f
source=$1
target=$2
owner_uid=$3
runtime_digest=$4
runtime_bytes=$5
bundle_digest=$6
bundle_bytes=$7
token=$8
stage="$target.incoming-$token"

file_uid() { stat -c %u "$1"; }
file_mode() { stat -c %a "$1"; }
file_links() { stat -c %h "$1"; }
file_size() { stat -c %s "$1"; }
file_digest() { sha256sum "$1" | cut -d ' ' -f 1; }
validate_file() {
  path=$1 mode=$2 digest=$3 bytes=$4 links=$5
  [ -f "$path" ]
  [ ! -L "$path" ]
  [ "$(file_uid "$path")" = "$owner_uid" ]
  [ "$(file_mode "$path")" = "$mode" ]
  if [ "$links" = exact ]; then
    [ "$(file_links "$path")" = 1 ]
  else
    [ "$(file_links "$path")" -ge 1 ]
  fi
  [ "$(file_size "$path")" = "$bytes" ]
  [ "$(file_digest "$path")" = "$digest" ]
}
validate_generation() {
  directory=$1
  [ -d "$directory" ]
  [ ! -L "$directory" ]
  [ "$(file_uid "$directory")" = "$owner_uid" ]
  [ "$(file_mode "$directory")" = 700 ]
  links=$2
  validate_file "$directory/runtime" 700 "$runtime_digest" "$runtime_bytes" "$links"
  validate_file "$directory/daemon.mjs" 600 "$bundle_digest" "$bundle_bytes" "$links"
  [ -f "$directory/manifest" ]
  [ ! -L "$directory/manifest" ]
  [ "$(file_uid "$directory/manifest")" = "$owner_uid" ]
  [ "$(file_mode "$directory/manifest")" = 600 ]
  [ "$(file_links "$directory/manifest")" = 1 ]
  [ "$(stat -c %s "$directory/manifest")" = 145 ]
  [ "$(wc -l < "$directory/manifest")" = 2 ]
  printf 'runtime %s\ndaemon %s\n' "$runtime_digest" "$bundle_digest" |
    cmp -s - "$directory/manifest"
}

parent=$(dirname "$target")
[ -d "$parent" ]
[ ! -L "$parent" ]
[ "$(file_uid "$parent")" = "$owner_uid" ]
[ "$(file_mode "$parent")" = 700 ]
if [ -e "$target" ] || [ -L "$target" ]; then
  if [ -d "$target" ] && [ ! -L "$target" ] && [ -f "$target/manifest" ] && [ ! -L "$target/manifest" ] &&
    ! printf 'runtime %s\ndaemon %s\n' "$runtime_digest" "$bundle_digest" | cmp -s - "$target/manifest"; then
    printf 'The persistent active generation at %s was published from another Tend build than the one deploying now.\n' "$target" >&2
    exit 1
  fi
  validate_generation "$target" exact
  exit 0
fi
validate_generation "$source" source
[ ! -e "$stage" ]
[ ! -L "$stage" ]
umask 077
mkdir -m 700 "$stage"
install -m 700 "$source/runtime" "$stage/runtime"
install -m 600 "$source/daemon.mjs" "$stage/daemon.mjs"
install -m 600 "$source/manifest" "$stage/manifest"
validate_generation "$stage" exact
sync -f "$stage/runtime"
sync -f "$stage/daemon.mjs"
sync -f "$stage/manifest"
sync -f "$stage"
mv -T -n "$stage" "$target"
[ ! -e "$stage" ]
[ ! -L "$stage" ]
sync -f "$parent"
validate_generation "$target" exact
`

export const publishPersistentActiveCommand = (input: {
  readonly source: RemoteDaemonPlan
  readonly target: RemoteDaemonPlan
  readonly ownerUid: string
  readonly descriptor: LinuxArtifactDescriptor
  readonly token: string
}): readonly string[] => {
  if (!/^[0-9a-f]{32}$/.test(input.token)) {
    throw new Error("The maintenance artifact publication was refused.")
  }
  return [
    "/bin/sh",
    "-c",
    PUBLISH_ACTIVE_GENERATION,
    "tend-maintenance-publish-active",
    input.source.active.directory,
    input.target.active.directory,
    input.ownerUid,
    input.descriptor.runtime.sha256,
    String(input.descriptor.runtime.bytes),
    input.descriptor.daemonBundle.sha256,
    String(input.descriptor.daemonBundle.bytes),
    input.token,
  ]
}

const PUBLISH_PRIVATE_FILE = `
set -eu
set -f
path=$1
owner_uid=$2
expected_digest=$3
expected_bytes=$4
token=$5
parent=$(dirname "$path")
stage="$path.incoming-$token"
file_uid() { stat -c %u "$1"; }
file_mode() { stat -c %a "$1"; }
file_links() { stat -c %h "$1"; }
file_size() { stat -c %s "$1"; }
file_digest() { sha256sum "$1" | cut -d ' ' -f 1; }
validate() {
  [ -f "$1" ]
  [ ! -L "$1" ]
  [ "$(file_uid "$1")" = "$owner_uid" ]
  [ "$(file_mode "$1")" = 600 ]
  [ "$(file_links "$1")" = 1 ]
  [ "$(file_size "$1")" = "$expected_bytes" ]
  [ "$(file_digest "$1")" = "$expected_digest" ]
}
[ -d "$parent" ]
[ ! -L "$parent" ]
[ "$(file_uid "$parent")" = "$owner_uid" ]
[ "$(file_mode "$parent")" = 700 ]
if [ -e "$path" ] || [ -L "$path" ]; then
  validate "$path"
  exit 0
fi
[ ! -e "$stage" ]
[ ! -L "$stage" ]
umask 077
( set -C; : > "$stage" )
dd of="$stage" bs=65536 conv=notrunc 2>/dev/null
validate "$stage"
sync -f "$stage"
mv -T -n "$stage" "$path"
[ ! -e "$stage" ]
[ ! -L "$stage" ]
sync -f "$parent"
validate "$path"
`

export const publishPrivateRemoteFileCommand = (input: {
  readonly path: string
  readonly ownerUid: string
  readonly contents: string
  readonly token: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => {
  if (!/^[0-9a-f]{32}$/.test(input.token) || input.contents.length === 0) {
    throw new Error("The maintenance private file publication was refused.")
  }
  return {
    argv: [
      "/bin/sh",
      "-c",
      PUBLISH_PRIVATE_FILE,
      "tend-maintenance-publish-private",
      input.path,
      input.ownerUid,
      createHash("sha256").update(input.contents).digest("hex"),
      String(Buffer.byteLength(input.contents)),
      input.token,
    ],
    stdin: input.contents,
  }
}


const INSPECT_PRIVATE_FILE = `
set -eu
set -f
path=$1
owner_uid=$2
expected_digest=$3
expected_bytes=$4
parent=$(dirname "$path")
[ -d "$parent" ]
[ ! -L "$parent" ]
[ "$(stat -c %u "$parent")" = "$owner_uid" ]
[ "$(stat -c %a "$parent")" = 700 ]
if [ ! -e "$path" ] && [ ! -L "$path" ]; then
  printf 'missing-v1\\n'
  exit 0
fi
[ -f "$path" ]
[ ! -L "$path" ]
[ "$(stat -c %u "$path")" = "$owner_uid" ]
[ "$(stat -c %a "$path")" = 600 ]
[ "$(stat -c %h "$path")" = 1 ]
[ "$(stat -c %s "$path")" = "$expected_bytes" ]
[ "$(sha256sum "$path" | cut -d ' ' -f 1)" = "$expected_digest" ]
printf 'matching-v1\\n'
`

/** Read-only custody check before deciding whether the exact persistent
 * service must restart to load a home-issued verifier. Never adopts a peer. */
export const inspectPrivateRemoteFileCommand = (input: {
  readonly path: string
  readonly ownerUid: string
  readonly contents: string
}): readonly string[] => [
  "/bin/sh", "-c", INSPECT_PRIVATE_FILE, "tend-maintenance-private-file-state",
  input.path, input.ownerUid, createHash("sha256").update(input.contents).digest("hex"),
  String(Buffer.byteLength(input.contents)),
]

/** Existing-route adoption checks only identity custody. Legacy public grants
 * stay inert until the single machine grant owner receives the home snapshot. */
export const existingMachinePhoneRouteProofCommand = (input: {
  readonly runtimePath: string
  readonly stateDirectory: string
  readonly ownerUid: string
  readonly machineRouteId: string
  readonly relayUrl: string
  readonly savedFingerprint?: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => {
  const relay = new URL(input.relayUrl)
  if (!isRouteId(input.machineRouteId) || !["ws:", "wss:"].includes(relay.protocol) ||
      relay.username || relay.password || relay.search || relay.hash ||
      /[\r\n\0]/.test(input.relayUrl) ||
      (input.savedFingerprint !== undefined && !/^[a-z2-7]{32}$/.test(input.savedFingerprint))) {
    throw new Error("The existing machine phone route was refused.")
  }
  return {
    argv: [input.runtimePath, "--managed-phone-maintenance-v1", "existing-phone-route",
      input.stateDirectory, input.ownerUid, input.savedFingerprint ?? "unrecorded"],
    stdin: JSON.stringify({ relay: `${input.relayUrl}\n`, route: input.machineRouteId }),
  }
}

/** Canonical systemd-user ownership for one persistent remote Tend daemon. */

import { createHash } from "node:crypto"

import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { remoteUserCommand, type SshCommandResult } from "./machine-ssh"
import { RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE } from "./provision-gate-seal"
import {
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
} from "./remote-state-migration-contract"

const UNIT_NAME = "dev.michiadas.tend.daemon.service"
const PREPARE_RUNTIME_DIRECTORY =
  'set -eu; runtime=$1; uid=$2; ' +
  'if [ ! -e "$runtime" ] && [ ! -L "$runtime" ]; then umask 077; mkdir -- "$runtime"; fi; ' +
  '[ -d "$runtime" ]; [ ! -L "$runtime" ]; ' +
  '[ "$(stat -c %u "$runtime")" = "$uid" ]; ' +
  '[ "$(stat -c %a "$runtime")" = 700 ]'
const VALIDATE_MIGRATION_AUTHORITY =
  'set -eu; receipt=$1; state=$2; marker=$3; document=$4; uid=$5; receipt_digest=$6; receipt_bytes=$7; marker_digest=$8; marker_bytes=$9; ' +
  'root=$(dirname "$state"); ' +
  '[ "$receipt" = "$root/state-migration-v1.receipt" ]; ' +
  '[ "$marker" = "$state/.tend-state-migration-v1.json" ]; ' +
  '[ "$document" = "$state/state-document.json" ]; ' +
  'file_uid() { stat -c %u "$1" 2>/dev/null || stat -f %u "$1"; }; ' +
  'file_mode() { stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"; }; ' +
  'file_links() { stat -c %h "$1" 2>/dev/null || stat -f %l "$1"; }; ' +
  'file_size() { stat -c %s "$1" 2>/dev/null || stat -f %z "$1"; }; ' +
  'file_digest() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d " " -f 1; else shasum -a 256 "$1" | cut -d " " -f 1; fi; }; ' +
  'validate_directory() { [ -d "$1" ]; [ ! -L "$1" ]; [ "$(file_uid "$1")" = "$uid" ]; [ "$(file_mode "$1")" = 700 ]; }; ' +
  'validate_file() { [ -f "$1" ]; [ ! -L "$1" ]; [ "$(file_uid "$1")" = "$uid" ]; [ "$(file_mode "$1")" = 600 ]; [ "$(file_links "$1")" = 1 ]; }; ' +
  'validate_directory "$root"; validate_directory "$state"; ' +
  'validate_file "$receipt"; validate_file "$marker"; validate_file "$document"; ' +
  '[ "$(file_size "$receipt")" = "$receipt_bytes" ]; [ "$(file_digest "$receipt")" = "$receipt_digest" ]; ' +
  '[ "$(file_size "$marker")" = "$marker_bytes" ]; [ "$(file_digest "$marker")" = "$marker_digest" ]; ' +
  '[ "$(file_size "$document")" -gt 0 ]'
const VALIDATE_USER_SERVICE_UNIT = `
set -eu
set -f
home=$1
unit_directory=$2
unit=$3
uid=$4
expected_digest=$5
expected_bytes=$6
config_directory="$home/.config"
systemd_directory="$config_directory/systemd"
[ "$unit_directory" = "$systemd_directory/user" ]
[ "$unit" = "$unit_directory/dev.michiadas.tend.daemon.service" ]

file_uid() {
  stat -c %u "$1" 2>/dev/null || stat -f %u "$1"
}

file_mode() {
  stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"
}

file_links() {
  stat -c %h "$1" 2>/dev/null || stat -f %l "$1"
}

file_size() {
  stat -c %s "$1" 2>/dev/null || stat -f %z "$1"
}

file_digest() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

validate_directory() {
  [ -d "$1" ]
  [ ! -L "$1" ]
  [ "$(file_uid "$1")" = "$uid" ]
  directory_mode=$(file_mode "$1")
  [ $((0$directory_mode & 022)) = 0 ]
}

for directory in "$home" "$config_directory" "$systemd_directory" "$unit_directory"; do
  validate_directory "$directory"
done
[ -f "$unit" ]
[ ! -L "$unit" ]
[ "$(file_uid "$unit")" = "$uid" ]
[ "$(file_mode "$unit")" = 600 ]
[ "$(file_links "$unit")" = 1 ]
[ "$(file_size "$unit")" = "$expected_bytes" ]
[ "$(file_digest "$unit")" = "$expected_digest" ]
`

const INSTALL_USER_SERVICE = `set -eu
home=$1
unit_directory=$2
unit=$3
uid=$4
expected_digest=$5
expected_bytes=$6
token=$7
config_directory="$home/.config"
systemd_directory="$config_directory/systemd"
stage="$unit.incoming-$token"
stage_owned=0

step=input-validation
cleanup() {
  status=$?
  trap - EXIT HUP INT TERM
  if [ "$stage_owned" = 1 ] &&
     [ -f "$stage" ] &&
     [ ! -L "$stage" ] &&
     [ "$(file_identity "$stage")" = "$stage_identity" ]; then
    rm -f -- "$stage"
  fi
  if [ "$status" != 0 ]; then
    printf 'Tend user service installation failed during %s.\n' "$step" >&2
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

[ "$unit_directory" = "$systemd_directory/user" ]
[ "$unit" = "$unit_directory/dev.michiadas.tend.daemon.service" ]
printf '%s' "$uid" | grep -q '^[0-9][0-9]*$'
printf '%s' "$expected_digest" | grep -q '^[0-9a-f]\\{64\\}$'
printf '%s' "$expected_bytes" | grep -q '^[1-9][0-9]*$'
printf '%s' "$token" | grep -q '^[0-9a-f]\\{32\\}$'

file_uid() {
  stat -c %u "$1" 2>/dev/null || stat -f %u "$1"
}

file_mode() {
  stat -c %a "$1" 2>/dev/null || stat -f %Lp "$1"
}

file_links() {
  stat -c %h "$1" 2>/dev/null || stat -f %l "$1"
}

file_size() {
  stat -c %s "$1" 2>/dev/null || stat -f %z "$1"
}

file_identity() {
  stat -c '%d:%i' "$1" 2>/dev/null || stat -f '%d:%i' "$1"
}

file_digest() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}

sync_path() {
  sync -f "$1"
}

validate_directory() {
  directory=$1
  [ -d "$directory" ]
  [ ! -L "$directory" ]
  [ "$(file_uid "$directory")" = "$uid" ]
  directory_mode=$(file_mode "$directory")
  [ $((0$directory_mode & 022)) = 0 ]
}

step=directory-validation
validate_directory "$home"
for directory in "$config_directory" "$systemd_directory" "$unit_directory"; do
  if [ ! -e "$directory" ] && [ ! -L "$directory" ]; then
    umask 077
    mkdir "$directory"
  fi
  validate_directory "$directory"
done

step=stage-create
umask 077
( set -C; : > "$stage" )
stage_identity=$(file_identity "$stage")
stage_owned=1
[ -f "$stage" ]
[ ! -L "$stage" ]
[ "$(file_uid "$stage")" = "$uid" ]
[ "$(file_mode "$stage")" = 600 ]
[ "$(file_links "$stage")" = 1 ]
step=stage-write
dd of="$stage" bs=65536 conv=notrunc 2>/dev/null
[ "$(file_identity "$stage")" = "$stage_identity" ]
[ "$(file_size "$stage")" = "$expected_bytes" ]
[ "$(file_digest "$stage")" = "$expected_digest" ]
sync_path "$stage"

step=standing-unit-validation
validate_unit() {
  [ -f "$unit" ]
  [ ! -L "$unit" ]
  [ "$(file_uid "$unit")" = "$uid" ]
  [ "$(file_mode "$unit")" = 600 ]
  [ "$(file_links "$unit")" = 1 ]
  [ "$(file_size "$unit")" = "$expected_bytes" ]
  [ "$(file_digest "$unit")" = "$expected_digest" ]
  cmp -s "$stage" "$unit"
}

if [ -e "$unit" ] || [ -L "$unit" ]; then
  validate_unit
  sync_path "$unit_directory"
  exit 0
fi

step=unit-publish
mv -n -- "$stage" "$unit"
if [ -e "$stage" ] || [ -L "$stage" ]; then
  validate_unit
  sync_path "$unit_directory"
  exit 0
fi
stage_owned=0
sync_path "$unit_directory"
step=published-unit-validation
[ -f "$unit" ]
[ ! -L "$unit" ]
[ "$(file_uid "$unit")" = "$uid" ]
[ "$(file_mode "$unit")" = 600 ]
[ "$(file_links "$unit")" = 1 ]
[ "$(file_size "$unit")" = "$expected_bytes" ]
[ "$(file_digest "$unit")" = "$expected_digest" ]
trap - EXIT HUP INT TERM
`

const systemdWord = (word: string): string =>
  `"${word
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll('"', '\\"')
    .replaceAll("$", () => "$$")
    .replaceAll("%", "%%")}"`

const systemctl = (...argv: readonly string[]): readonly string[] =>
  remoteUserCommand(["systemctl", "--user", ...argv])

const userServiceUnitIdentity = (unitText: string) => ({
  digest: createHash("sha256").update(unitText).digest("hex"),
  bytes: String(Buffer.byteLength(unitText)),
})

export type RemoteUserServicePlan = Readonly<{
  daemon: RemoteDaemonPlan
  owner: Readonly<{
    uid: string
    home: string
  }>
  service: Readonly<{
    unitName: string
    unitDirectory: string
    unitPath: string
    unitText: string
    runtimePreparation: readonly string[]
    legacyFencePreparation: readonly string[]
    stateDocumentPath: string
    migrationMarker: Readonly<{
      path: string
      text: string
    }>
    migrationReceipt: Readonly<{
      path: string
      text: string
      validation: readonly string[]
    }>
  }>
  preflight: Readonly<{
    linger: readonly string[]
    manager: readonly string[]
    unit: readonly string[]
  }>
  lifecycle: Readonly<{
    daemonReload: readonly string[]
    enable: readonly string[]
    proof: readonly string[]
    start: readonly string[]
    restart: readonly string[]
    stop: readonly string[]
  }>
}>

export const remoteUserServiceInstallCommand = (
  plan: RemoteUserServicePlan,
  token: string,
): readonly string[] => {
  if (!/^[0-9a-f]{32}$/.test(token)) {
    throw new Error("The remote user service installation was refused.")
  }
  const unitIdentity = userServiceUnitIdentity(plan.service.unitText)
  return [
    "sh",
    "-c",
    INSTALL_USER_SERVICE,
    "tend-user-service-install",
    plan.owner.home,
    plan.service.unitDirectory,
    plan.service.unitPath,
    plan.owner.uid,
    unitIdentity.digest,
    unitIdentity.bytes,
    token,
  ]
}

export class RemoteUserServicePrerequisiteFailure extends Error {
  readonly name = "RemoteUserServicePrerequisiteFailure"

  constructor() {
    super("The remote user service prerequisites were refused.")
  }
}

export const proveRemoteUserServicePrerequisites = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> => {
  const linger = await runRemote(plan.preflight.linger)
  if (linger.exitCode !== 0 || linger.stdout !== "yes\n") {
    throw new RemoteUserServicePrerequisiteFailure()
  }
  const manager = await runRemote(plan.preflight.manager)
  if (manager.exitCode !== 0) {
    throw new RemoteUserServicePrerequisiteFailure()
  }
  const unit = await runRemote(plan.preflight.unit)
  if (unit.exitCode !== 0) {
    throw new RemoteUserServicePrerequisiteFailure()
  }
}

export class RemoteUserServiceProofFailure extends Error {
  readonly name = "RemoteUserServiceProofFailure"

  constructor() {
    super("The remote user service proof was refused.")
  }
}

const readRemoteUserServiceProperties = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Map<string, string>> => {
  const result = await runRemote(plan.lifecycle.proof)
  if (result.exitCode !== 0 || !result.stdout.endsWith("\n")) {
    throw new RemoteUserServiceProofFailure()
  }

  const properties = new Map<string, string>()
  for (const line of result.stdout.slice(0, -1).split("\n")) {
    const separator = line.indexOf("=")
    if (separator <= 0) throw new RemoteUserServiceProofFailure()
    const key = line.slice(0, separator)
    if (properties.has(key)) throw new RemoteUserServiceProofFailure()
    properties.set(key, line.slice(separator + 1))
  }
  return properties
}

const exactRemoteUserServiceBase = (
  plan: RemoteUserServicePlan,
): ReadonlyMap<string, string> =>
  new Map([
    ["UnitFileState", "enabled"],
    ["LoadState", "loaded"],
    ["FragmentPath", plan.service.unitPath],
    ["DropInPaths", ""],
    ["NeedDaemonReload", "no"],
  ])

export const proveRemoteUserService = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{ mainPid: string }>> => {
  const properties = await readRemoteUserServiceProperties(plan, runRemote)

  const mainPid = properties.get("MainPID")
  const expected = new Map<string, string>([
    ...exactRemoteUserServiceBase(plan),
    ["ActiveState", "active"],
    ["SubState", "running"],
  ])
  if (
    properties.size !== expected.size + 1 ||
    mainPid === undefined ||
    !/^[1-9][0-9]{0,6}$/.test(mainPid) ||
    Number(mainPid) >= 4_194_304 ||
    [...expected].some(([key, value]) => properties.get(key) !== value)
  ) {
    throw new RemoteUserServiceProofFailure()
  }

  return { mainPid }
}

const proveRemoteUserServiceWithoutProcess = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
  acceptedStates: ReadonlySet<string>,
): Promise<void> => {
  const properties = await readRemoteUserServiceProperties(plan, runRemote)
  const state = `${properties.get("ActiveState") ?? ""}/${properties.get("SubState") ?? ""}`
  const expected = exactRemoteUserServiceBase(plan)
  if (
    properties.size !== expected.size + 3 ||
    properties.get("MainPID") !== "0" ||
    !acceptedStates.has(state) ||
    [...expected].some(([key, value]) => properties.get(key) !== value)
  ) {
    throw new RemoteUserServiceProofFailure()
  }
}

/** Prove the exact installed unit is not supervising or restarting a process. */
export const proveRemoteUserServiceQuiescent = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> =>
  proveRemoteUserServiceWithoutProcess(
    plan,
    runRemote,
    new Set(["inactive/dead"]),
  )

/** Prove systemd is between attempts for this exact restartable unit. */
export const proveRemoteUserServiceRestartBackoff = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> =>
  proveRemoteUserServiceWithoutProcess(
    plan,
    runRemote,
    new Set(["activating/auto-restart", "failed/failed"]),
  )

export const createRemoteUserServicePlan = (input: {
  readonly remoteUid: string
  readonly remoteHome: string
  readonly machineId: string
}): RemoteUserServicePlan => {
  let daemon: RemoteDaemonPlan
  try {
    daemon = createRemoteDaemonPlan({
      remoteUid: input.remoteUid,
      remoteHome: input.remoteHome,
      machineId: input.machineId,
    })
  } catch {
    throw new Error("The remote user service plan was refused.")
  }

  const unitDirectory = `${input.remoteHome}/.config/systemd/user`
  const unitPath = `${unitDirectory}/${UNIT_NAME}`
  const migrationReceipt = remoteStateMigrationReceiptV1({
    remoteUid: input.remoteUid,
    persistentStateDirectory: daemon.stateDirectory,
  })
  const migrationReceiptDigest = createHash("sha256")
    .update(migrationReceipt.text)
    .digest("hex")
  const migrationMarker = remoteStateMigrationMarkerV1({
    remoteUid: input.remoteUid,
    legacyStateDirectory: `/tmp/tend-daemon-${input.remoteUid}`,
    persistentStateDirectory: daemon.stateDirectory,
  })
  const migrationMarkerDigest = createHash("sha256")
    .update(migrationMarker.text)
    .digest("hex")
  const stateDocumentPath = `${daemon.stateDirectory}/state-document.json`
  const receiptValidation = [
    "/bin/sh",
    "-c",
    VALIDATE_MIGRATION_AUTHORITY,
    "tend-user-service-receipt",
    migrationReceipt.path,
    daemon.stateDirectory,
    migrationMarker.path,
    stateDocumentPath,
    input.remoteUid,
    migrationReceiptDigest,
    String(Buffer.byteLength(migrationReceipt.text)),
    migrationMarkerDigest,
    String(Buffer.byteLength(migrationMarker.text)),
  ]
  const runtimePreparation = [
    "/bin/sh",
    "-c",
    PREPARE_RUNTIME_DIRECTORY,
    "tend-user-service-runtime",
    daemon.runtimeDirectory,
    input.remoteUid,
  ]
  const legacyFencePreparation = [
    "/bin/sh",
    "-c",
    RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
    "tend-user-service-retired-fence",
    daemon.runtimeDirectory,
    `${daemon.runtimeDirectory}/provision.lock`,
    `${daemon.runtimeDirectory}/provision.gate`,
    input.remoteUid,
  ]
  const unitText = `[Unit]
Description=Tend remote daemon
StartLimitIntervalSec=0
ConditionPathExists=${migrationReceipt.path}

[Service]
Type=simple
ExecStartPre=${receiptValidation.map(systemdWord).join(" ")}
ExecStartPre=${runtimePreparation.map(systemdWord).join(" ")}
ExecStartPre=${legacyFencePreparation.map(systemdWord).join(" ")}
ExecStart=${daemon.process.launcherArgv.map(systemdWord).join(" ")}
WorkingDirectory=${input.remoteHome}
Restart=always
OOMPolicy=continue
RestartSec=2s
TimeoutStopSec=15s
KillMode=process
UMask=0077

[Install]
WantedBy=default.target
`
  const unitIdentity = userServiceUnitIdentity(unitText)

  return {
    daemon,
    owner: {
      uid: input.remoteUid,
      home: input.remoteHome,
    },
    service: {
      unitName: UNIT_NAME,
      unitDirectory,
      unitPath,
      unitText,
      runtimePreparation,
      legacyFencePreparation,
      stateDocumentPath,
      migrationMarker,
      migrationReceipt: {
        ...migrationReceipt,
        validation: receiptValidation,
      },
    },
    preflight: {
      linger: [
        "loginctl",
        "show-user",
        input.remoteUid,
        "--property=Linger",
        "--value",
      ],
      manager: systemctl("show-environment"),
      unit: [
        "/bin/sh",
        "-c",
        VALIDATE_USER_SERVICE_UNIT,
        "tend-user-service-unit-proof",
        input.remoteHome,
        unitDirectory,
        unitPath,
        input.remoteUid,
        unitIdentity.digest,
        unitIdentity.bytes,
      ],
    },
    lifecycle: {
      daemonReload: systemctl("--no-ask-password", "daemon-reload"),
      enable: systemctl("--no-ask-password", "enable", unitPath),
      proof: systemctl(
        "show",
        UNIT_NAME,
        "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
      ),
      start: systemctl("--no-ask-password", "start", UNIT_NAME),
      restart: systemctl("--no-ask-password", "restart", UNIT_NAME),
      stop: systemctl("--no-ask-password", "stop", UNIT_NAME),
    },
  }
}

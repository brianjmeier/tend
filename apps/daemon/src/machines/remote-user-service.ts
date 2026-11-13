
import { createHash } from "node:crypto"

import { compareTendBuilds } from "../../../../packages/protocol/src/build-version"

import {
  createRemoteDaemonPlanLaunchedAs,
  type RemoteDaemonLaunchSpelling,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { isOwnReservationDropIn } from "./daemon-reservations"
import { remoteUserCommand, type SshCommandResult } from "./machine-ssh"
import { RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE } from "./provision-gate-seal"
import {
  remoteStateMigrationMarkerV1,
  remoteStateMigrationReceiptV1,
} from "./remote-state-migration-contract"

const UNIT_NAME = "dev.michiadas.tend.daemon.service"

export type UnitRung = Readonly<{
  name: string
  launch: RemoteDaemonLaunchSpelling
  oomPolicy: "unset" | "continue"
  launchFloor: string
}>

export const UNIT_LADDER = [
  {
    name: "before-oom-containment-v1",
    launch: "contexts-directory",
    oomPolicy: "unset",
    launchFloor: "0.1.0",
  },
  {
    name: "before-station-rename-v1",
    launch: "contexts-directory",
    oomPolicy: "continue",
    launchFloor: "0.1.0",
  },
  {
    name: "current",
    launch: "stations-directory",
    oomPolicy: "continue",
    launchFloor: "0.0.1-alpha.59",
  },
] as const satisfies readonly UnitRung[]

export type UnitRungName = (typeof UNIT_LADDER)[number]["name"]

export const unitRungPosition = (name: UnitRungName): number =>
  UNIT_LADDER.findIndex((rung) => rung.name === name)

export const unitRungNamed = (name: UnitRungName): UnitRung =>
  UNIT_LADDER[unitRungPosition(name)]!

export const isBelowLaunchFloor = (buildId: string, name: UnitRungName): boolean => {
  const order = compareTendBuilds(buildId, unitRungNamed(name).launchFloor)
  return order === undefined || order < 0
}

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
const READ_USER_SERVICE_UNIT = `
set -eu
set -f
home=$1
unit_directory=$2
unit=$3
uid=$4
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
digest=$(file_digest "$unit")
bytes=$(file_size "$unit")
printf '%s %s\\n' "$digest" "$bytes"
`

const INSTALL_USER_SERVICE = `set -eu
home=$1
unit_directory=$2
unit=$3
uid=$4
expected_digest=$5
expected_bytes=$6
token=$7
predecessor_digest=$8
predecessor_bytes=$9
shift 9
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
if [ "$predecessor_digest" = none ]; then
  [ "$predecessor_bytes" = 0 ]
else
  printf '%s' "$predecessor_digest" | grep -q '^[0-9a-f]\\{64\\}$'
  printf '%s' "$predecessor_bytes" | grep -q '^[1-9][0-9]*$'
fi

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

reload_manager() {
  if [ "$#" -gt 0 ]; then
    step=manager-reload
    "$@"
  fi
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

validate_unit_identity() {
  digest=$1
  bytes=$2
  [ -f "$unit" ] || return 1
  [ ! -L "$unit" ] || return 1
  [ "$(file_uid "$unit")" = "$uid" ] || return 1
  [ "$(file_mode "$unit")" = 600 ] || return 1
  [ "$(file_links "$unit")" = 1 ] || return 1
  [ "$(file_size "$unit")" = "$bytes" ] || return 1
  [ "$(file_digest "$unit")" = "$digest" ] || return 1
}

validate_desired_unit() {
  validate_unit_identity "$expected_digest" "$expected_bytes" || return 1
  cmp -s "$stage" "$unit"
}

if [ -e "$unit" ] || [ -L "$unit" ]; then
  step=standing-unit-validation
  if validate_desired_unit; then
    sync_path "$unit_directory"
    reload_manager "$@"
    exit 0
  fi
  [ "$predecessor_digest" != none ]
  predecessor_identity=$(file_identity "$unit")
  validate_unit_identity "$predecessor_digest" "$predecessor_bytes"
  step=predecessor-revalidation
  [ "$(file_identity "$unit")" = "$predecessor_identity" ]
  validate_unit_identity "$predecessor_digest" "$predecessor_bytes"
  mv -f -- "$stage" "$unit"
  stage_owned=0
  sync_path "$unit_directory"
  step=published-unit-validation
  validate_unit_identity "$expected_digest" "$expected_bytes"
  reload_manager "$@"
  trap - EXIT HUP INT TERM
  exit 0
fi

step=unit-publish
mv -n -- "$stage" "$unit"
if [ -e "$stage" ] || [ -L "$stage" ]; then
  validate_desired_unit
  sync_path "$unit_directory"
  reload_manager "$@"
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
reload_manager "$@"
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
  rung: UnitRungName
  account: RemoteUserServicePlanInput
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

const renderRemoteUserServiceUnit = (
  input: Readonly<{
    daemon: RemoteDaemonPlan
    ownerHome: string
    migrationReceiptPath: string
    receiptValidation: readonly string[]
    runtimePreparation: readonly string[]
    legacyFencePreparation: readonly string[]
  }>,
  rung: UnitRung,
): string => `[Unit]
Description=Tend remote daemon
StartLimitIntervalSec=0
ConditionPathExists=${input.migrationReceiptPath}

[Service]
Type=simple
ExecStartPre=${input.receiptValidation.map(systemdWord).join(" ")}
ExecStartPre=${input.runtimePreparation.map(systemdWord).join(" ")}
ExecStartPre=${input.legacyFencePreparation.map(systemdWord).join(" ")}
ExecStart=${input.daemon.process.launcherArgv.map(systemdWord).join(" ")}
WorkingDirectory=${input.ownerHome}
Restart=always
${rung.oomPolicy === "continue" ? "OOMPolicy=continue\n" : ""}RestartSec=2s
TimeoutStopSec=15s
KillMode=process
UMask=0077

[Install]
WantedBy=default.target
`

export const remoteUserServiceUnitIdentity = (
  plan: RemoteUserServicePlan,
): Readonly<{ digest: string; bytes: string }> =>
  userServiceUnitIdentity(plan.service.unitText)

export type UnitPublication = Readonly<{
  replacing: UnitRungName | "nothing"
  reloadManager: boolean
}>

export const remoteUserServiceInstallCommand = (
  plan: RemoteUserServicePlan,
  token: string,
  publication: UnitPublication,
): readonly string[] => {
  if (!/^[0-9a-f]{32}$/.test(token)) {
    throw new Error("The remote user service installation was refused.")
  }
  const unitIdentity = userServiceUnitIdentity(plan.service.unitText)
  const predecessorIdentity =
    publication.replacing === "nothing"
      ? { digest: "none", bytes: "0" }
      : remoteUserServiceUnitIdentity(
          createRemoteUserServicePlanAtRung(plan.account, publication.replacing),
        )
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
    predecessorIdentity.digest,
    predecessorIdentity.bytes,
    ...(publication.reloadManager ? plan.lifecycle.daemonReload : []),
  ]
}

export type RemoteUserServicePrerequisiteRefusal =
  | Readonly<{ check: "linger" }>
  | Readonly<{ check: "manager" }>
  | Readonly<{ check: "unit"; unit: "unreadable" }>
  | Readonly<{ check: "unit"; unit: "unknown"; digest: string }>
  | Readonly<{
      check: "unit"
      unit: "other-rung"
      installed: UnitRungName
      expected: UnitRungName
    }>

const describePrerequisiteRefusal = (
  refusal: RemoteUserServicePrerequisiteRefusal,
): string => {
  if (refusal.check === "linger") {
    return "systemd lingering is not enabled for the remote user."
  }
  if (refusal.check === "manager") {
    return "the systemd user manager did not answer."
  }
  if (refusal.unit === "unreadable") {
    return "the installed user unit is missing or not privately owned."
  }
  if (refusal.unit === "unknown") return `unknown unit ${refusal.digest}.`
  return `the installed user unit is ${refusal.installed}, not ${refusal.expected}.`
}

export class RemoteUserServicePrerequisiteFailure extends Error {
  readonly name = "RemoteUserServicePrerequisiteFailure"
  readonly check: RemoteUserServicePrerequisiteRefusal["check"]
  readonly plainCause: string

  constructor(readonly refusal: RemoteUserServicePrerequisiteRefusal) {
    super(
      `The remote user service prerequisites were refused: ${describePrerequisiteRefusal(refusal)}`,
    )
    this.check = refusal.check
    this.plainCause = `its Tend service cannot be set up: ${describePrerequisiteRefusal(refusal).replace(/\.$/, "")}`
  }
}

const INSTALLED_UNIT_ANSWER = /^([0-9a-f]{64}) ([1-9][0-9]*)\n$/

export const identifyInstalledUnit = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<RemoteUserServicePlan> => {
  const linger = await runRemote(plan.preflight.linger)
  if (linger.exitCode !== 0 || linger.stdout !== "yes\n") {
    throw new RemoteUserServicePrerequisiteFailure({ check: "linger" })
  }
  const manager = await runRemote(plan.preflight.manager)
  if (manager.exitCode !== 0) {
    throw new RemoteUserServicePrerequisiteFailure({ check: "manager" })
  }
  const unit = await runRemote(plan.preflight.unit)
  const installed = INSTALLED_UNIT_ANSWER.exec(unit.stdout)
  if (unit.exitCode !== 0 || installed === null) {
    throw new RemoteUserServicePrerequisiteFailure({ check: "unit", unit: "unreadable" })
  }
  const [, digest, bytes] = installed
  const recognised = UNIT_LADDER.map((rung) =>
    createRemoteUserServicePlanAtRung(plan.account, rung.name),
  ).find((candidate) => {
    const identity = remoteUserServiceUnitIdentity(candidate)
    return identity.digest === digest && identity.bytes === bytes
  })
  if (recognised === undefined) {
    throw new RemoteUserServicePrerequisiteFailure({
      check: "unit",
      unit: "unknown",
      digest: digest!,
    })
  }
  return recognised
}

export const unitPlanOfDigest = (
  account: RemoteUserServicePlanInput,
  digest: string,
): RemoteUserServicePlan | undefined =>
  UNIT_LADDER.map((rung) => createRemoteUserServicePlanAtRung(account, rung.name)).find(
    (candidate) => remoteUserServiceUnitIdentity(candidate).digest === digest,
  )

export const proveRemoteUserServicePrerequisites = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> => {
  const installed = await identifyInstalledUnit(plan, runRemote)
  if (installed.rung !== plan.rung) {
    throw new RemoteUserServicePrerequisiteFailure({
      check: "unit",
      unit: "other-rung",
      installed: installed.rung,
      expected: plan.rung,
    })
  }
}

export class RemoteUserServiceProofFailure extends Error {
  readonly name = "RemoteUserServiceProofFailure"
  readonly plainCause: string

  constructor(saw: string, unrecognised: readonly string[]) {
    super(`The remote user service proof was refused: ${saw}`)
    this.plainCause = unrecognised.length > 0
      ? `its Tend service has settings this build doesn't recognise (${unrecognised.join(", ")})`
      : `its Tend service is not in the state this build expects (${saw})`
  }
}

const ownReservationDirectory = (plan: RemoteUserServicePlan): string =>
  `/run/user/${plan.owner.uid}/systemd/user.control/${plan.service.unitName}.d/`

const unrecognisedDropIns = async (
  plan: RemoteUserServicePlan,
  dropIns: string,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<readonly string[]> => {
  const paths = dropIns.split(" ").filter((path) => path !== "")
  const unrecognised: string[] = []
  for (const [index, path] of paths.entries()) {
    const name = path.slice(path.lastIndexOf("/") + 1)
    const own = paths.indexOf(path) === index && path === `${ownReservationDirectory(plan)}${name}`
    const text = own ? await runRemote(["cat", "--", path]) : undefined
    if (text === undefined || text.exitCode !== 0 || !isOwnReservationDropIn(name, text.stdout)) unrecognised.push(name)
  }
  return unrecognised
}

type ServiceProperties = { readonly properties: Map<string, string>; readonly unrecognised: readonly string[] }

const sawProperties = (
  properties: ReadonlyMap<string, string>,
  keys: readonly string[],
): string => keys.length === 0
  ? `the unit answered ${[...properties.keys()].join(",")}`
  : keys.map((key) => `${key}=${properties.get(key) ?? "(missing)"}`).join(", ")

const differing = (
  properties: ReadonlyMap<string, string>,
  expected: ReadonlyMap<string, string>,
): readonly string[] =>
  [...expected].filter(([key, value]) => properties.get(key) !== value).map(([key]) => key)

const readRemoteUserServiceProperties = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<ServiceProperties> => {
  const result = await runRemote(plan.lifecycle.proof)
  if (result.exitCode !== 0 || !result.stdout.endsWith("\n")) {
    throw new RemoteUserServiceProofFailure(`systemctl show exited ${result.exitCode}`, [])
  }

  const properties = new Map<string, string>()
  for (const line of result.stdout.slice(0, -1).split("\n")) {
    const separator = line.indexOf("=")
    if (separator <= 0) throw new RemoteUserServiceProofFailure(`systemctl show answered the line "${line}"`, [])
    const key = line.slice(0, separator)
    if (properties.has(key)) throw new RemoteUserServiceProofFailure(`systemctl show answered ${key} twice`, [])
    properties.set(key, line.slice(separator + 1))
  }
  const unrecognised = await unrecognisedDropIns(plan, properties.get("DropInPaths") ?? "", runRemote)
  if (unrecognised.length === 0 && properties.has("DropInPaths")) properties.set("DropInPaths", "")
  return { properties, unrecognised }
}

const exactRemoteUserServiceBase = (
  plan: RemoteUserServicePlan,
): ReadonlyMap<string, string> =>
  new Map([
    ["UnitFileState", "enabled"],
    ["LoadState", "loaded"],
    ["FragmentPath", plan.service.unitPath],
    ["DropInPaths", ""],
  ])

const proveRunningRemoteUserService = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
  acceptedReloadStates: ReadonlySet<string>,
): Promise<Readonly<{ mainPid: string }>> => {
  const { properties, unrecognised } = await readRemoteUserServiceProperties(plan, runRemote)

  const mainPid = properties.get("MainPID")
  const expected = new Map<string, string>([
    ...exactRemoteUserServiceBase(plan),
    ["ActiveState", "active"],
    ["SubState", "running"],
  ])
  if (
    properties.size !== expected.size + 2 ||
    mainPid === undefined ||
    !/^[1-9][0-9]{0,6}$/.test(mainPid) ||
    Number(mainPid) >= 4_194_304 ||
    !acceptedReloadStates.has(properties.get("NeedDaemonReload") ?? "") ||
    [...expected].some(([key, value]) => properties.get(key) !== value)
  ) {
    throw new RemoteUserServiceProofFailure(sawProperties(properties, [
      ...differing(properties, expected),
      ...(acceptedReloadStates.has(properties.get("NeedDaemonReload") ?? "") ? [] : ["NeedDaemonReload"]),
      ...(mainPid !== undefined && /^[1-9][0-9]{0,6}$/.test(mainPid) && Number(mainPid) < 4_194_304 ? [] : ["MainPID"]),
    ]), unrecognised)
  }

  return { mainPid }
}

export const proveRemoteUserService = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{ mainPid: string }>> =>
  proveRunningRemoteUserService(plan, runRemote, new Set(["no"]))

export const proveRemoteUserServiceDuringUnitUpgrade = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{ mainPid: string }>> =>
  proveRunningRemoteUserService(plan, runRemote, new Set(["no", "yes"]))

const proveRemoteUserServiceWithoutProcess = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
  acceptedStates: ReadonlySet<string>,
): Promise<void> => {
  const { properties, unrecognised } = await readRemoteUserServiceProperties(plan, runRemote)
  const state = `${properties.get("ActiveState") ?? ""}/${properties.get("SubState") ?? ""}`
  const expected = exactRemoteUserServiceBase(plan)
  if (
    properties.size !== expected.size + 4 ||
    properties.get("MainPID") !== "0" ||
    properties.get("NeedDaemonReload") !== "no" ||
    !acceptedStates.has(state) ||
    [...expected].some(([key, value]) => properties.get(key) !== value)
  ) {
    throw new RemoteUserServiceProofFailure(sawProperties(properties, [
      ...differing(properties, new Map([...expected, ["NeedDaemonReload", "no"], ["MainPID", "0"]])),
      ...(acceptedStates.has(state) ? [] : ["ActiveState", "SubState"]),
    ]), unrecognised)
  }
}

export const proveRemoteUserServiceQuiescent = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> =>
  proveRemoteUserServiceWithoutProcess(
    plan,
    runRemote,
    new Set(["inactive/dead", "failed/failed"]),
  )

export const proveRemoteUserServiceRestartBackoff = async (
  plan: RemoteUserServicePlan,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<void> =>
  proveRemoteUserServiceWithoutProcess(
    plan,
    runRemote,
    new Set(["activating/auto-restart"]),
  )

type RemoteUserServicePlanInput = Readonly<{
  readonly remoteUid: string
  readonly remoteHome: string
  readonly machineId: string
}>

export const createRemoteUserServicePlanAtRung = (
  input: RemoteUserServicePlanInput,
  rungName: UnitRungName,
): RemoteUserServicePlan => {
  const rung = unitRungNamed(rungName)
  let daemon: RemoteDaemonPlan
  try {
    daemon = createRemoteDaemonPlanLaunchedAs(
      {
        remoteUid: input.remoteUid,
        remoteHome: input.remoteHome,
        machineId: input.machineId,
      },
      rung.launch,
    )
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
  const unitText = renderRemoteUserServiceUnit(
    {
      daemon,
      ownerHome: input.remoteHome,
      migrationReceiptPath: migrationReceipt.path,
      receiptValidation,
      runtimePreparation,
      legacyFencePreparation,
    },
    rung,
  )

  return {
    rung: rungName,
    account: {
      remoteUid: input.remoteUid,
      remoteHome: input.remoteHome,
      machineId: input.machineId,
    },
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
        READ_USER_SERVICE_UNIT,
        "tend-user-service-unit-proof",
        input.remoteHome,
        unitDirectory,
        unitPath,
        input.remoteUid,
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

export const createRemoteUserServicePlan = (
  input: RemoteUserServicePlanInput,
): RemoteUserServicePlan => createRemoteUserServicePlanAtRung(input, "current")

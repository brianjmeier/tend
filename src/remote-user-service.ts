/** Canonical systemd-user ownership for one persistent remote Tend daemon. */

import { createHash } from "node:crypto"

import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { remoteUserCommand } from "./machine-ssh"

const UNIT_NAME = "dev.michiadas.tend.daemon.service"
const PREPARE_RUNTIME_DIRECTORY =
  'set -eu; runtime=$1; uid=$2; ' +
  'if [ ! -e "$runtime" ] && [ ! -L "$runtime" ]; then umask 077; mkdir -- "$runtime"; fi; ' +
  '[ -d "$runtime" ]; [ ! -L "$runtime" ]; ' +
  '[ "$(stat -c %u "$runtime")" = "$uid" ]; ' +
  '[ "$(stat -c %a "$runtime")" = 700 ]'
const VALIDATE_MIGRATION_RECEIPT =
  'set -eu; receipt=$1; uid=$2; expected_digest=$3; expected_bytes=$4; ' +
  '[ -f "$receipt" ]; [ ! -L "$receipt" ]; ' +
  'receipt_uid=$(stat -c %u "$receipt" 2>/dev/null || stat -f %u "$receipt"); ' +
  'receipt_mode=$(stat -c %a "$receipt" 2>/dev/null || stat -f %Lp "$receipt"); ' +
  'receipt_links=$(stat -c %h "$receipt" 2>/dev/null || stat -f %l "$receipt"); ' +
  'receipt_bytes=$(stat -c %s "$receipt" 2>/dev/null || stat -f %z "$receipt"); ' +
  'if command -v sha256sum >/dev/null 2>&1; then receipt_digest=$(sha256sum "$receipt" | cut -d " " -f 1); else receipt_digest=$(shasum -a 256 "$receipt" | cut -d " " -f 1); fi; ' +
  '[ "$receipt_uid" = "$uid" ]; [ "$receipt_mode" = 600 ]; ' +
  '[ "$receipt_links" = 1 ]; [ "$receipt_bytes" = "$expected_bytes" ]; ' +
  '[ "$receipt_digest" = "$expected_digest" ]'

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
  exit 0
fi

step=unit-publish
mv -n -- "$stage" "$unit"
if [ -e "$stage" ] || [ -L "$stage" ]; then
  validate_unit
  exit 0
fi
stage_owned=0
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
    .replaceAll('"', '\\"')
    .replaceAll("$", () => "$$")
    .replaceAll("%", "%%")}"`

const systemctl = (...argv: readonly string[]): readonly string[] =>
  remoteUserCommand(["systemctl", "--user", ...argv])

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
    migrationReceipt: Readonly<{
      path: string
      text: string
      validation: readonly string[]
    }>
  }>
  preflight: Readonly<{
    linger: readonly string[]
    manager: readonly string[]
  }>
  lifecycle: Readonly<{
    daemonReload: readonly string[]
    enable: readonly string[]
    isEnabled: readonly string[]
    fragmentPath: readonly string[]
    dropInPaths: readonly string[]
    activeState: readonly string[]
    mainPid: readonly string[]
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
  const unitBytes = Buffer.byteLength(plan.service.unitText)
  const unitDigest = createHash("sha256")
    .update(plan.service.unitText)
    .digest("hex")
  return [
    "sh",
    "-c",
    INSTALL_USER_SERVICE,
    "tend-user-service-install",
    plan.owner.home,
    plan.service.unitDirectory,
    plan.service.unitPath,
    plan.owner.uid,
    unitDigest,
    String(unitBytes),
    token,
  ]
}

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
  const migrationReceiptPath = `${daemon.root}/state-migration-v1.receipt`
  const migrationReceiptText = `tend-remote-state-migration-v1
uid ${input.remoteUid}
state ${daemon.stateDirectory}
`
  const migrationReceiptDigest = createHash("sha256")
    .update(migrationReceiptText)
    .digest("hex")
  const receiptValidation = [
    "/bin/sh",
    "-c",
    VALIDATE_MIGRATION_RECEIPT,
    "tend-user-service-receipt",
    migrationReceiptPath,
    input.remoteUid,
    migrationReceiptDigest,
    String(Buffer.byteLength(migrationReceiptText)),
  ]
  const runtimePreparation = [
    "/bin/sh",
    "-c",
    PREPARE_RUNTIME_DIRECTORY,
    "tend-user-service-runtime",
    daemon.runtimeDirectory,
    input.remoteUid,
  ]
  const unitText = `[Unit]
Description=Tend remote daemon
StartLimitIntervalSec=0
ConditionPathExists=${systemdWord(migrationReceiptPath)}

[Service]
Type=simple
ExecStartPre=${receiptValidation.map(systemdWord).join(" ")}
ExecStartPre=${runtimePreparation.map(systemdWord).join(" ")}
ExecStart=${daemon.process.launcherArgv.map(systemdWord).join(" ")}
WorkingDirectory=${systemdWord(input.remoteHome)}
Restart=always
RestartSec=2s
TimeoutStopSec=15s
KillMode=process
UMask=0077

[Install]
WantedBy=default.target
`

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
      migrationReceipt: {
        path: migrationReceiptPath,
        text: migrationReceiptText,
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
    },
    lifecycle: {
      daemonReload: systemctl("--no-ask-password", "daemon-reload"),
      enable: systemctl("--no-ask-password", "enable", unitPath),
      isEnabled: systemctl("is-enabled", UNIT_NAME),
      fragmentPath: systemctl(
        "show",
        UNIT_NAME,
        "--property=FragmentPath",
        "--value",
      ),
      dropInPaths: systemctl(
        "show",
        UNIT_NAME,
        "--property=DropInPaths",
        "--value",
      ),
      activeState: systemctl(
        "show",
        UNIT_NAME,
        "--property=ActiveState",
        "--value",
      ),
      mainPid: systemctl(
        "show",
        UNIT_NAME,
        "--property=MainPID",
        "--value",
      ),
      start: systemctl("--no-ask-password", "start", UNIT_NAME),
      restart: systemctl("--no-ask-password", "restart", UNIT_NAME),
      stop: systemctl("--no-ask-password", "stop", UNIT_NAME),
    },
  }
}

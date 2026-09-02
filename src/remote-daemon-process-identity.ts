/** Exact Linux process identity shared by daemon admission and retirement. */

import type { SshCommandResult } from "./machine-ssh"
import type { RemoteDaemonPlan } from "./remote-daemon-plan"

export const EXACT_ACTIVE_REMOTE_DAEMON_PROCESS = `
process_is_exact() {
  candidate_runtime=$1
  [ -r "$proc_root/$pid/status" ] || return 1
  [ "$(awk '/^Uid:/{print $2}' "$proc_root/$pid/status")" = "$expected_uid" ] || return 1
  [ "$(readlink "$proc_root/$pid/exe")" = "$candidate_runtime" ] || return 1
  printf '%s\\0' "$@" | cmp -s - "$proc_root/$pid/cmdline"
}
`

const PROVE_REMOTE_DAEMON_PROCESS_RECEIPT = `
set -eu
set -f
daemon_lock=$1
expected_uid=$2
proc_root=$3
expected_pid=$4
shift 4
[ "$#" -gt 1 ]
runtime=$1
bundle=$2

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

[ -f "$daemon_lock" ]
[ ! -L "$daemon_lock" ]
[ "$(file_uid "$daemon_lock")" = "$expected_uid" ]
[ "$(file_mode "$daemon_lock")" = 600 ]
[ "$(file_links "$daemon_lock")" = 1 ]
[ "$(file_size "$daemon_lock")" -le 128 ]
pair=$(sed -n 's/^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$/\\1 \\2/p' "$daemon_lock")
[ -n "$pair" ]
set -- $pair "$@"
pid=$1
lock_uid=$2
shift 2
[ "$pid" = "$expected_pid" ]
[ "$lock_uid" = "$expected_uid" ]
expected_lock=$(printf '{"version":1,"pid":%s,"uid":%s}' "$pid" "$lock_uid")
[ "$(file_size "$daemon_lock")" = "\${#expected_lock}" ]
[ "$(cat "$daemon_lock")" = "$expected_lock" ]
[ -f "$runtime" ]
[ ! -L "$runtime" ]
[ "$(file_uid "$runtime")" = "$expected_uid" ]
[ -f "$bundle" ]
[ ! -L "$bundle" ]
[ "$(file_uid "$bundle")" = "$expected_uid" ]
${EXACT_ACTIVE_REMOTE_DAEMON_PROCESS}
process_is_exact "$@"
`

type RemoteDaemonProcessReceiptInput = Readonly<{
  daemon: RemoteDaemonPlan
  ownerUid: string
  mainPid: string
}>

const validPid = (pid: string): boolean =>
  /^[1-9][0-9]{0,6}$/.test(pid) && Number(pid) < 4_194_304

export const remoteDaemonProcessReceiptCommand = (
  input: RemoteDaemonProcessReceiptInput & Readonly<{ procRoot?: string }>,
): readonly string[] => {
  const procRoot = input.procRoot ?? "/proc"
  if (
    !/^(0|[1-9][0-9]{0,9})$/.test(input.ownerUid) ||
    !validPid(input.mainPid) ||
    procRoot.length > 2048 ||
    !procRoot.startsWith("/") ||
    procRoot.includes("\n") ||
    procRoot.includes("\0")
  ) {
    throw new Error("The remote daemon process receipt command was refused.")
  }
  return [
    "/bin/sh",
    "-c",
    PROVE_REMOTE_DAEMON_PROCESS_RECEIPT,
    "tend-daemon-process-receipt",
    input.daemon.socket.lockPath,
    input.ownerUid,
    procRoot,
    input.mainPid,
    ...input.daemon.process.argv,
  ]
}

export class RemoteDaemonProcessReceiptFailure extends Error {
  readonly name = "RemoteDaemonProcessReceiptFailure"

  constructor() {
    super("The remote daemon process receipt was refused.")
  }
}

export const proveRemoteDaemonProcessReceipt = async (
  input: RemoteDaemonProcessReceiptInput,
  runRemote: (argv: readonly string[]) => Promise<SshCommandResult>,
): Promise<Readonly<{ mainPid: string }>> => {
  const result = await runRemote(remoteDaemonProcessReceiptCommand(input))
  if (result.exitCode !== 0 || result.stdout !== "") {
    throw new RemoteDaemonProcessReceiptFailure()
  }
  return { mainPid: input.mainPid }
}

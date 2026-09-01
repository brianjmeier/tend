/** One immutable layout and process identity for a remote Tend daemon. */

import { remoteUserCommand } from "./machine-ssh"
import { isRemoteMachineId } from "./machine-id"

export type RemoteDaemonPlan = Readonly<{
  root: string
  socket: Readonly<{
    path: string
    lockPath: string
  }>
  contextsPath: string
  provision: Readonly<{
    gatePath: string
    lockPath: string
  }>
  artifactsPath: string
  active: Readonly<{
    directory: string
    runtimePath: string
    bundlePath: string
    manifestPath: string
  }>
  process: Readonly<{
    executable: string
    argv: readonly string[]
    environment: "user-login"
    launcherArgv: readonly string[]
  }>
}>

type RemoteDaemonLayout = Omit<RemoteDaemonPlan, "process">

const UID_PATTERN = /^(0|[1-9][0-9]{0,9})$/
const ROOT_PATTERN = /^\/tmp\/tend-[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/

const createRemoteDaemonLayout = (input: {
  readonly remoteUid: string
  readonly remoteRoot?: string
}): RemoteDaemonLayout => {
  const root = input.remoteRoot ?? `/tmp/tend-daemon-${input.remoteUid}`
  if (
    !UID_PATTERN.test(input.remoteUid) ||
    !ROOT_PATTERN.test(root)
  ) {
    throw new Error("The remote daemon plan was refused.")
  }

  const socketPath = `${root}/tend.sock`
  const activeDirectory = `${root}/active`
  const activeRuntimePath = `${activeDirectory}/runtime`
  const activeBundlePath = `${activeDirectory}/daemon.mjs`
  const activeManifestPath = `${activeDirectory}/manifest`
  const contextsPath = `${root}/contexts`
  return {
    root,
    socket: {
      path: socketPath,
      lockPath: `${socketPath}.lock`,
    },
    contextsPath,
    provision: {
      gatePath: `${root}/provision.gate`,
      lockPath: `${root}/provision.lock`,
    },
    artifactsPath: `${root}/artifacts`,
    active: {
      directory: activeDirectory,
      runtimePath: activeRuntimePath,
      bundlePath: activeBundlePath,
      manifestPath: activeManifestPath,
    },
  }
}

export const remoteDaemonSocketPathForUid = (uid: number): string =>
  createRemoteDaemonLayout({ remoteUid: String(uid) }).socket.path

export const createRemoteDaemonPlan = (input: {
  readonly remoteUid: string
  readonly machineId: string
  readonly remoteRoot?: string
}): RemoteDaemonPlan => {
  if (!isRemoteMachineId(input.machineId)) {
    throw new Error("The remote daemon plan was refused.")
  }
  const layout = createRemoteDaemonLayout({
    remoteUid: input.remoteUid,
    ...(input.remoteRoot === undefined ? {} : { remoteRoot: input.remoteRoot }),
  })
  const argv = [
    layout.active.runtimePath,
    layout.active.bundlePath,
    "--socket-path",
    layout.socket.path,
    "--contexts-directory",
    layout.contextsPath,
    "--machine-id",
    input.machineId,
    "--artifact-manifest-path",
    layout.active.manifestPath,
  ]
  return {
    ...layout,
    process: {
      executable: layout.active.runtimePath,
      argv,
      environment: "user-login",
      launcherArgv: remoteUserCommand(argv),
    },
  }
}

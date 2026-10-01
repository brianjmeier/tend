/** One immutable layout and process identity for a remote Tend daemon. */

import { remoteUserCommand } from "./machine-ssh"
import { isRemoteMachineId } from "./machine-id"
import { machineEndpointCredentialPath } from "./machine-endpoint-credential"

export type RemoteDaemonPlan = Readonly<{
  root: string
  stateDirectory: string
  runtimeDirectory: string
  socket: Readonly<{
    path: string
    lockPath: string
  }>
  stationsPath: string
  machineEndpoint: Readonly<{
    credentialPath: string
  }>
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
type RemoteDaemonRoot = Readonly<{
  kind: "legacy-override" | "persistent"
  path: string
}>

const UID_PATTERN = /^(0|[1-9][0-9]{0,9})$/
const ROOT_PATTERN = /^\/tmp\/tend-[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/
const HOME_COMPONENT_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/
const PERSISTENT_ROOT_PATTERN =
  /^\/(?:[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\/){1,16}[.]local\/share\/dev[.]michiadas[.]tend$/

export const persistentRemoteDaemonRootForHome = (
  remoteHome: string,
): string => {
  if (
    remoteHome.length > 1024 ||
    !remoteHome.startsWith("/") ||
    remoteHome === "/" ||
    !remoteHome.slice(1).split("/").every((part) =>
      HOME_COMPONENT_PATTERN.test(part),
    )
  ) {
    throw new Error("The remote daemon plan was refused.")
  }
  return `${remoteHome}/.local/share/dev.michiadas.tend`
}

const createRemoteDaemonLayout = (input: {
  readonly remoteUid: string
  readonly root: RemoteDaemonRoot
}): RemoteDaemonLayout => {
  const root = input.root.path
  if (
    !UID_PATTERN.test(input.remoteUid) ||
    (input.root.kind === "legacy-override"
      ? !ROOT_PATTERN.test(root)
      : !PERSISTENT_ROOT_PATTERN.test(root))
  ) {
    throw new Error("The remote daemon plan was refused.")
  }

  const persistent = input.root.kind === "persistent"
  const stateDirectory = persistent ? `${root}/state` : root
  const runtimeDirectory = persistent
    ? `/tmp/tend-daemon-${input.remoteUid}`
    : root
  const socketPath = `${runtimeDirectory}/tend.sock`
  const activeDirectory = `${root}/active`
  const activeRuntimePath = `${activeDirectory}/runtime`
  const activeBundlePath = `${activeDirectory}/daemon.mjs`
  const activeManifestPath = `${activeDirectory}/manifest`
  const stationsPath = `${stateDirectory}/hosted-stations`
  return {
    root,
    stateDirectory,
    runtimeDirectory,
    socket: {
      path: socketPath,
      lockPath: `${socketPath}.lock`,
    },
    stationsPath,
    machineEndpoint: {
      credentialPath: machineEndpointCredentialPath(stateDirectory),
    },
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
  createRemoteDaemonLayout({
    remoteUid: String(uid),
    root: {
      kind: "legacy-override",
      path: `/tmp/tend-daemon-${uid}`,
    },
  }).socket.path

/** How a launch names the hosted stations root: builds before the station
 *  rename read only `--contexts-directory <state>/contexts`. */
export type RemoteDaemonLaunchSpelling = "stations-directory" | "contexts-directory"

type RemoteDaemonPlanInput = {
  readonly remoteUid: string
  readonly machineId: string
  readonly remoteRoot?: string
  readonly remoteHome?: string
}

export const createRemoteDaemonPlan = (input: RemoteDaemonPlanInput): RemoteDaemonPlan =>
  createRemoteDaemonPlanLaunchedAs(input, "stations-directory")

export const createRemoteDaemonPlanLaunchedAs = (
  input: RemoteDaemonPlanInput,
  spelling: RemoteDaemonLaunchSpelling,
): RemoteDaemonPlan => {
  if (
    !isRemoteMachineId(input.machineId) ||
    (input.remoteRoot !== undefined && input.remoteHome !== undefined)
  ) {
    throw new Error("The remote daemon plan was refused.")
  }
  const remoteRoot =
    input.remoteRoot ??
    (input.remoteHome === undefined
      ? `/tmp/tend-daemon-${input.remoteUid}`
      : persistentRemoteDaemonRootForHome(input.remoteHome))
  const layout = createRemoteDaemonLayout({
    remoteUid: input.remoteUid,
    root: {
      kind: input.remoteHome === undefined ? "legacy-override" : "persistent",
      path: remoteRoot,
    },
  })
  const argv = [
    layout.active.runtimePath,
    layout.active.bundlePath,
    "--socket-path",
    layout.socket.path,
    ...(layout.stateDirectory === layout.runtimeDirectory
      ? []
      : ["--state-directory", layout.stateDirectory]),
    ...(spelling === "stations-directory"
      ? ["--stations-directory", layout.stationsPath]
      : ["--contexts-directory", `${layout.stateDirectory}/contexts`]),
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

/** Versioned, maintenance-only evolution of an already-persistent user unit. */

import { createDaemonRuntime } from "../runtime/daemon-runtime"

import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshCommandResult,
  type SshConnection,
} from "./machine-ssh"
import {
  observePersistentRemoteDaemon,
  observePersistentRemoteDaemonDuringUnitUpgrade,
  type PersistentRemoteDaemonObservation,
} from "./persistent-remote-daemon-adoption"
import { withPersistentRemoteGate } from "./remote-maintenance-commands"
import {
  decodeRemoteStateAuthorityProbe,
  remoteStateAuthorityProbeCommand,
} from "./remote-state-authority"
import {
  createRemoteUserServicePlan,
  createRemoteUserServicePredecessorPlan,
  REMOTE_USER_SERVICE_PREDECESSOR,
  remoteUserServiceInstallCommand,
} from "./remote-user-service"

export type RemoteUserServiceUnitUpgradePort = Readonly<{
  observePredecessor(): Promise<PersistentRemoteDaemonObservation>
  observePublishedDuringUpgrade(): Promise<PersistentRemoteDaemonObservation>
  proveMacClientClosed(): Promise<void>
  publishAndReload(): Promise<void>
  observePublished(): Promise<PersistentRemoteDaemonObservation>
}>

const sameObservation = (
  left: PersistentRemoteDaemonObservation,
  right: PersistentRemoteDaemonObservation,
): boolean =>
  left.mainPid === right.mainPid &&
  left.activeIdentity.runtimeDigest === right.activeIdentity.runtimeDigest &&
  left.activeIdentity.runtimeBytes === right.activeIdentity.runtimeBytes &&
  left.activeIdentity.bundleDigest === right.activeIdentity.bundleDigest &&
  left.activeIdentity.bundleBytes === right.activeIdentity.bundleBytes &&
  left.health.buildId === right.health.buildId &&
  left.health.generation === right.health.generation

export const runRemoteUserServiceUnitUpgrade = async (
  port: RemoteUserServiceUnitUpgradePort,
): Promise<PersistentRemoteDaemonObservation> => {
  let before: PersistentRemoteDaemonObservation
  try {
    before = await port.observePredecessor()
  } catch (predecessorFailure) {
    try {
      before = await port.observePublishedDuringUpgrade()
    } catch (publishedFailure) {
      throw new AggregateError(
        [predecessorFailure, publishedFailure],
        "The remote user-service predecessor was refused.",
      )
    }
  }

  await port.proveMacClientClosed()
  await port.publishAndReload()
  const after = await port.observePublished()
  if (!sameObservation(before, after)) {
    throw new Error("The standing daemon changed during its unit upgrade.")
  }
  return after
}

type RemoteAccount = Readonly<{
  uid: string
  home: string
}>

const exactLine = (
  result: SshCommandResult,
  pattern: RegExp,
): string | undefined =>
  result.exitCode === 0 && pattern.test(result.stdout)
    ? result.stdout.slice(0, -1)
    : undefined

const remoteAccount = async (
  connection: SshConnection,
): Promise<RemoteAccount> => {
  const uidResult = await connection.runRemote(["id", "-u"])
  const uid = exactLine(uidResult, /^(0|[1-9][0-9]{0,9})\n$/)
  if (uid === undefined) throw new Error("The remote machine user id was refused.")
  const passwd = await connection.runRemote([
    "/bin/sh",
    "-c",
    'set -eu; command -v getent >/dev/null; exec getent passwd "$1"',
    "tend-unit-upgrade-passwd",
    uid,
  ])
  if (passwd.exitCode !== 0 || !passwd.stdout.endsWith("\n")) {
    throw new Error("The remote machine login account was refused.")
  }
  const fields = passwd.stdout.slice(0, -1).split(":")
  const [, , recordUid, , , home] = fields
  if (
    fields.length !== 7 ||
    recordUid !== uid ||
    home === undefined ||
    !/^\/[A-Za-z0-9_./-]{1,1023}$/.test(home)
  ) {
    throw new Error("The remote machine login account was refused.")
  }
  return { uid, home }
}

const requireSuccess = (result: SshCommandResult): void => {
  if (result.exitCode === 0) return
  const detail = result.stderr.trim()
  throw new Error(
    detail.length === 0
      ? "The remote unit upgrade was refused."
      : `The remote unit upgrade was refused: ${detail}`,
  )
}

export const upgradeRemoteUserServiceOverSsh = async (options: {
  readonly host: string
  readonly proveMacClientClosed: (input: {
    readonly allowedControlPath: string
  }) => Promise<void>
  readonly report?: (message: string) => void
}): Promise<Readonly<{ status: "ready"; machineId: string }>> => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  const pool = createSshConnectionPool({ scope, runner: createBunSshProcessRunner() })
  scope.own(() => pool.stop())
  const report = options.report ?? (() => {})

  try {
    const connection = await pool.connection(options.host)
    await connection.ensureMaster()
    const account = await remoteAccount(connection)
    const planInput = {
      remoteUid: account.uid,
      remoteHome: account.home,
      machineId: connection.id,
    } as const
    const published = createRemoteUserServicePlan(planInput)
    const predecessor = createRemoteUserServicePredecessorPlan(
      planInput,
      REMOTE_USER_SERVICE_PREDECESSOR,
    )
    const authorityResult = await connection.runRemote(
      remoteStateAuthorityProbeCommand({
        remoteUid: account.uid,
        legacyStateDirectory: published.daemon.runtimeDirectory,
        persistentStateDirectory: published.daemon.stateDirectory,
      }),
    )
    if (
      decodeRemoteStateAuthorityProbe(
        authorityResult.exitCode,
        authorityResult.stdout,
      ) !== "persistent"
    ) {
      throw new Error("The remote machine does not have persistent Tend authority.")
    }
    report(`preflight: ${connection.id} (persistent)`)

    const result = await runRemoteUserServiceUnitUpgrade({
      observePredecessor: () =>
        observePersistentRemoteDaemon(predecessor, (argv) =>
          connection.runRemote(argv),
        ),
      observePublishedDuringUpgrade: () =>
        observePersistentRemoteDaemonDuringUnitUpgrade(published, (argv) =>
          connection.runRemote(argv),
        ),
      proveMacClientClosed: () =>
        options.proveMacClientClosed({
          allowedControlPath: connection.controlPath,
        }),
      publishAndReload: async () => {
        const installation = remoteUserServiceInstallCommand(
          published,
          crypto.randomUUID().replaceAll("-", ""),
          {
            replacePredecessor: REMOTE_USER_SERVICE_PREDECESSOR,
            reloadManager: true,
          },
        )
        const result = await connection.runRemote(
          withPersistentRemoteGate({
            daemon: published.daemon,
            ownerUid: account.uid,
            argv: installation,
          }),
          { stdin: published.service.unitText },
        )
        requireSuccess(result)
        report("user service: exact predecessor replaced and manager reloaded")
      },
      observePublished: () =>
        observePersistentRemoteDaemon(published, (argv) =>
          connection.runRemote(argv),
        ),
    })
    report(`user service: standing daemon ${result.mainPid} preserved`)
    return { status: "ready", machineId: connection.id }
  } finally {
    await runtime.dispose()
  }
}

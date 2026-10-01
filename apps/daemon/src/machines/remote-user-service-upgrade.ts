/** Maintenance-only moves of a persistent user unit along the unit ladder. */

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { compareBuildVersions } from "../../../../packages/protocol/src/build-version"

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
  createRemoteUserServicePlanAtRung,
  identifyInstalledUnit,
  remoteUserServiceInstallCommand,
  UNIT_LADDER,
  unitRungNamed,
  unitRungPosition,
  type UnitRungName,
} from "./remote-user-service"

export type RemoteUserServiceUnitMovePort = Readonly<{
  identifyInstalled(): Promise<UnitRungName>
  /** The daemon standing under the `installed` unit with `launchedBy`'s
   *  argv, on either side of a manager reload. */
  observeStanding(
    installed: UnitRungName,
    launchedBy: UnitRungName,
  ): Promise<PersistentRemoteDaemonObservation>
  proveMacClientClosed(): Promise<void>
  publishAndReload(from: UnitRungName, to: UnitRungName): Promise<void>
  restart(): Promise<void>
  observeMoved(rung: UnitRungName): Promise<PersistentRemoteDaemonObservation>
  awaitRestarted(
    rung: UnitRungName,
    previousPid: string,
  ): Promise<PersistentRemoteDaemonObservation>
}>

type StandingUnit = Readonly<{
  unit: UnitRungName
  launchedBy: UnitRungName
  observation: PersistentRemoteDaemonObservation
}>

const sameLaunch = (left: UnitRungName, right: UnitRungName): boolean =>
  unitRungNamed(left).launch === unitRungNamed(right).launch

const sameDaemon = (
  left: PersistentRemoteDaemonObservation,
  right: PersistentRemoteDaemonObservation,
): boolean =>
  left.activeIdentity.runtimeDigest === right.activeIdentity.runtimeDigest &&
  left.activeIdentity.runtimeBytes === right.activeIdentity.runtimeBytes &&
  left.activeIdentity.bundleDigest === right.activeIdentity.bundleDigest &&
  left.activeIdentity.bundleBytes === right.activeIdentity.bundleBytes &&
  left.health.buildId === right.health.buildId &&
  left.health.generation === right.health.generation

/** The rungs a unit passes through from `from` to `to`, `from` excluded. */
export const unitLadderPath = (
  from: UnitRungName,
  to: UnitRungName,
): readonly UnitRungName[] => {
  const start = unitRungPosition(from)
  const end = unitRungPosition(to)
  if (end >= start) {
    return UNIT_LADDER.slice(start + 1, end + 1).map((rung) => rung.name)
  }
  return UNIT_LADDER.slice(end, start)
    .map((rung) => rung.name)
    .reverse()
}

const observeStanding = async (
  port: RemoteUserServiceUnitMovePort,
  installed: UnitRungName,
): Promise<StandingUnit> => {
  const launches = [
    installed,
    ...UNIT_LADDER.map((rung) => rung.name).filter(
      (name, index, names) =>
        !sameLaunch(name, installed) &&
        names.findIndex((other) => sameLaunch(other, name)) === index,
    ),
  ]
  const failures: unknown[] = []
  for (const launchedBy of launches) {
    try {
      const observation = await port.observeStanding(installed, launchedBy)
      return { unit: installed, launchedBy, observation }
    } catch (error) {
      failures.push(error)
    }
  }
  throw new AggregateError(
    failures,
    `The daemon standing under the ${installed} unit was refused.`,
  )
}

const refuseBelowLaunchFloor = (
  buildId: string,
  installed: UnitRungName,
  path: readonly UnitRungName[],
): void => {
  for (const name of path) {
    const rung = unitRungNamed(name)
    const order = compareBuildVersions(buildId, rung.launchFloor)
    if (order === undefined || order < 0) {
      throw new Error(
        `The standing build ${buildId} is older than ${rung.launchFloor}, the oldest build that accepts the ${name} unit's launch; the unit stays ${installed}.`,
      )
    }
  }
}

const moveOne = async (
  port: RemoteUserServiceUnitMovePort,
  standing: StandingUnit,
  to: UnitRungName,
): Promise<StandingUnit> => {
  await port.publishAndReload(standing.unit, to)
  if (sameLaunch(standing.launchedBy, to)) {
    const after = await port.observeMoved(to)
    if (
      after.mainPid !== standing.observation.mainPid ||
      !sameDaemon(standing.observation, after)
    ) {
      throw new Error("The standing daemon changed during its unit move.")
    }
    return { unit: to, launchedBy: to, observation: after }
  }
  await port.restart()
  const after = await port.awaitRestarted(to, standing.observation.mainPid)
  if (
    after.mainPid === standing.observation.mainPid ||
    !sameDaemon(standing.observation, after)
  ) {
    throw new Error(
      "The daemon restarted under the moved unit is not the build that stood before it.",
    )
  }
  return { unit: to, launchedBy: to, observation: after }
}

/**
 * Walk the installed unit to `target` one rung at a time. A move between
 * rungs with one launch argv keeps the standing process; a move that changes
 * the argv restarts it and proves a new process of the same build. A move cut
 * off between publication and restart is finished first.
 */
export const moveRemoteUserServiceUnit = async (
  port: RemoteUserServiceUnitMovePort,
  target: UnitRungName,
): Promise<PersistentRemoteDaemonObservation> => {
  const installed = await port.identifyInstalled()
  const standing = await observeStanding(port, installed)
  const path = unitLadderPath(installed, target)
  refuseBelowLaunchFloor(standing.observation.health.buildId, installed, [installed, ...path])
  await port.proveMacClientClosed()
  let current = await moveOne(port, standing, installed)
  for (const next of path) {
    current = await moveOne(port, current, next)
  }
  return current.observation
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
      ? "The remote unit move was refused."
      : `The remote unit move was refused: ${detail}`,
  )
}

const RESTART_READINESS_MS = 90_000
const RESTART_POLL_MS = 1_000

export const moveRemoteUserServiceOverSsh = async (options: {
  readonly host: string
  readonly target: UnitRungName
  readonly proveMacClientClosed: (input: {
    readonly allowedControlPath: string
  }) => Promise<void>
  readonly report: (message: string) => void
}): Promise<Readonly<{ status: "ready"; machineId: string }>> => {
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  const pool = createSshConnectionPool({ scope, runner: createBunSshProcessRunner() })
  scope.own(() => pool.stop())
  const report = options.report

  try {
    const connection = await pool.connection(options.host)
    await connection.ensureMaster()
    const account = await remoteAccount(connection)
    const runRemote = (argv: readonly string[]) => connection.runRemote(argv)
    const planAt = (rung: UnitRungName) =>
      createRemoteUserServicePlanAtRung(
        {
          remoteUid: account.uid,
          remoteHome: account.home,
          machineId: connection.id,
        },
        rung,
      )
    const current = planAt("current")
    const authorityResult = await connection.runRemote(
      remoteStateAuthorityProbeCommand({
        remoteUid: account.uid,
        legacyStateDirectory: current.daemon.runtimeDirectory,
        persistentStateDirectory: current.daemon.stateDirectory,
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

    const gated = (argv: readonly string[]) =>
      withPersistentRemoteGate({
        daemon: current.daemon,
        ownerUid: account.uid,
        argv,
      })

    const result = await moveRemoteUserServiceUnit(
      {
        identifyInstalled: async () => {
          const installed = (await identifyInstalledUnit(current, runRemote)).rung
          report(`user service: installed unit is ${installed}`)
          return installed
        },
        observeStanding: (installed, launchedBy) =>
          observePersistentRemoteDaemonDuringUnitUpgrade(
            { ...planAt(installed), daemon: planAt(launchedBy).daemon },
            runRemote,
          ),
        proveMacClientClosed: () =>
          options.proveMacClientClosed({
            allowedControlPath: connection.controlPath,
          }),
        publishAndReload: async (from, to) => {
          const published = planAt(to)
          const installation = remoteUserServiceInstallCommand(
            published,
            crypto.randomUUID().replaceAll("-", ""),
            { replacing: from, reloadManager: true },
          )
          requireSuccess(
            await connection.runRemote(gated(installation), {
              stdin: published.service.unitText,
            }),
          )
          report(`user service: ${to} published over ${from} and manager reloaded`)
        },
        restart: async () => {
          requireSuccess(await connection.runRemote(gated(current.lifecycle.restart)))
          report("user service: restarted for its new launch")
        },
        observeMoved: (rung) => observePersistentRemoteDaemon(planAt(rung), runRemote),
        awaitRestarted: async (rung, previousPid) => {
          const deadline = Date.now() + RESTART_READINESS_MS
          let lastFailure: unknown = new Error("The restarted daemon is still the previous process.")
          while (Date.now() < deadline) {
            try {
              const observed = await observePersistentRemoteDaemon(planAt(rung), runRemote)
              if (observed.mainPid !== previousPid) return observed
            } catch (error) {
              lastFailure = error
            }
            await Bun.sleep(RESTART_POLL_MS)
          }
          throw new AggregateError(
            [lastFailure],
            `The daemon did not come back under the ${rung} unit within ${RESTART_READINESS_MS / 1000}s.`,
          )
        },
      },
      options.target,
    )
    report(`user service: ${options.target} stands with daemon ${result.mainPid}`)
    return { status: "ready", machineId: connection.id }
  } finally {
    await runtime.dispose()
  }
}

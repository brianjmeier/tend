import { beforeEach, afterEach, describe, expect, test } from "bun:test"
import { dropInNameOf, reservationAssignments, SET_PROPERTY_HEADER } from "./daemon-reservations"
import { DAEMON_CPU_WEIGHT, DAEMON_MEMORY_MIN_BYTES } from "./session-memory"
import { sequentialIds } from "./test-support/sequential-ids"
import {
  createDaemonRuntime,
  type DaemonRuntime,
  type DaemonScope,
} from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
let runtime: DaemonRuntime
let provisionerScope: DaemonScope
beforeEach(() => {
  runtime = createDaemonRuntime()
  provisionerScope = runtime.scope("services")
})
afterEach(() => runtime.dispose())
import { existsSync } from "node:fs"
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import {
  createSshConnectionPool,
  type SshConnection,
  type SshCommandResult,
  type SshCustodyProcess,
  type SshProcess,
  type SshProcessRunner,
} from "./machine-ssh"
import {
  createRemoteDaemonProvisioner,
  GLIBC_LOADER_VERSION_CHECK,
  type ManagedPhoneEndpoint,
} from "./machine-provisioner"
import {
  deriveArtifactGeneration,
  describeLinuxArtifact,
} from "./artifact-generation"


import { encodeMachineGrantAuthority } from "./machine-grant-authority"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { answerRemoteBatch, batchBound, batchSteps, isRemoteBatch } from "./test-support/remote-batch"
import { emptyStateDocument } from "../state/state-document"
import { encodeStateDocumentFile } from "../state/state-document-version"
import { routeOfMachineEndpointKey, type MachineEndpointKey } from "./machine-endpoint-key"
import { mintRelayKey } from "../../../../packages/protocol/src/route-relay-wire"
import { failureDetail, MachineUnavailable, RemoteDaemonNotReady } from "./machine-failures"
import {
  createRemoteUserServicePlan,
  createRemoteUserServicePlanAtRung,
  RemoteUserServicePrerequisiteFailure,
  remoteUserServiceUnitIdentity,
  UNIT_LADDER,
  unitRungNamed,
  type UnitRungName,
} from "./remote-user-service"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()
const result = (
  exitCode: number,
  stdout = "",
  stderr = "",
): SshCommandResult => ({ exitCode, stdout, stderr })
const passwdRecord =
  "brian:x:1000:1000:Brian:/home/brian:/bin/bash\n"
const devboxUnit = (rung: UnitRungName) =>
  createRemoteUserServicePlanAtRung(
    { remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal" },
    rung,
  )
const installedUnitAnswer = (rung: UnitRungName): string => {
  const identity = remoteUserServiceUnitIdentity(devboxUnit(rung))
  return `${identity.digest} ${identity.bytes}\n`
}
const rungOfUnitDigest = (digest: string | undefined): UnitRungName | undefined =>
  UNIT_LADDER.find((rung) => remoteUserServiceUnitIdentity(devboxUnit(rung.name)).digest === digest)?.name

const transactionCommandArgv = (argv: readonly string[]): readonly string[] =>
  argv[3] === "tend-transaction-command" ? transactionCommandArgv(argv.slice(10)) : argv

const tripOf = (argv: readonly string[]): string => {
  if (argv[0] === "flock") return "flock"
  if (argv[3] === "tend-user-service-install") return argv[3]
  if (argv.includes("systemctl")) return `systemctl ${argv.find((word) => ["start", "stop", "restart", "show", "daemon-reload", "enable"].includes(word)) ?? "other"}`
  if (argv[1] === "--managed-phone-maintenance-v1") return argv[2]!
  if (argv[3] === "tend-maintenance-publish-private") return argv[4]!.endsWith("/phone-probe.mjs") ? "probe" : "grant-authority"
  return argv[3] ?? argv[0]!
}

const defaultRuntime = new Uint8Array([1])
const defaultRuntimeArchive = Bun.gzipSync(defaultRuntime)
const defaultDaemonBundle = new TextEncoder().encode("daemon bundle")
const defaultDescriptor = describeLinuxArtifact({
  runtime: defaultRuntime,
  runtimeArchive: defaultRuntimeArchive,
  daemonBundle: defaultDaemonBundle,
})
const defaultGeneration = deriveArtifactGeneration(
  defaultDescriptor.runtime.sha256,
  defaultDescriptor.daemonBundle.sha256,
)

const health = (
  buildId = "0.1.8",
  artifactGeneration: string | null = defaultGeneration,
) =>
  `${JSON.stringify({
    protocolVersion: 1,
    daemonInstanceId: "daemon-remote",
    buildId,
    ...(artifactGeneration === null ? {} : { artifactGeneration }),
    status: "ready",
  })}\n200\n`

test("the glibc loader producer runs under the C locale", async () => {
  const directory = await temporary.create("tend-loader-locale-")
  const loader = join(directory, "loader")
  const observedLocale = join(directory, "locale")
  await writeFile(
    loader,
    `#!/bin/sh
printf '%s\n' "\${LC_ALL-unset}" > "$PRODUCER_ENV_PATH"
if [ "\${LC_ALL-unset}" = C ]; then
  printf 'ld.so (GNU libc) stable release version 2.25.\n'
else
  printf 'lokalisierte Version 2.25\n'
fi
`,
    { mode: 0o700 },
  )
  const environment: Record<string, string | undefined> = {
    ...process.env,
    LANG: "de_DE.UTF-8",
    PRODUCER_ENV_PATH: observedLocale,
  }
  delete environment.LC_ALL

  try {
    const child = Bun.spawn(
      [
        "/bin/sh",
        "-c",
        `set -eu
loader=$1
${GLIBC_LOADER_VERSION_CHECK}`,
        "tend-loader-check",
        loader,
      ],
      { env: environment, stdout: "pipe", stderr: "pipe" },
    )
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])

    expect({ exitCode, stdout, stderr }).toEqual({
      exitCode: 0,
      stdout: "",
      stderr: "",
    })
    expect(await readFile(observedLocale, "utf8")).toBe("C\n")
  } finally {
    await unlink(observedLocale).catch(() => undefined)
    await unlink(loader)
    await rmdir(directory)
  }
})

const fakeConnection = (
  answer: (
    argv: readonly string[],
    stdin: Uint8Array | string | undefined,
  ) => SshCommandResult,
  rootInspection: SshCommandResult = result(0),
  gcAnswer: (
    signal?: AbortSignal,
  ) => SshCommandResult | Promise<SshCommandResult> = () => result(0),
  forwardAnswer: () => void | Promise<void> = () => {},
  authority: "fresh" | "legacy" | "persistent" | (() => "fresh" | "legacy" | "persistent") = "legacy",
  recoverAnswer: () => SshCommandResult = () => result(0, "valid\n"),
  recoveryMutationAnswer: () => SshCommandResult = () => result(0),
  inspectAnswer: () => SshCommandResult = () => result(0, "no-previous\n"),
) => {
  const calls: Array<{
    argv: string[]
    stdin: Uint8Array | string | undefined
  }> = []
  const forwards: Array<[string, string]> = []
  const batches: Array<readonly (readonly string[])[]> = []
  const trips: string[] = []
  let insideBatch = false
  let ensured = 0
  const heldTokens = new Set<string>()
  let sealAnswerLost = false
  let sealRefusedBeforeAnchor = false
  let observationFails = false
  let leftovers: Leftovers | undefined
  let legacyFence: LegacyFence = (typeof authority === "function" ? authority() : authority) === "persistent" ? "sealed" : "empty"
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {
      ensured += 1
    },
    runRemote: async (argv, options) => {
      const command = transactionCommandArgv(argv)
      if (isRemoteBatch(command)) {
        batches.push(batchSteps(command))
        trips.push("batch")
        insideBatch = true
        try {
          return await answerRemoteBatch(command, (step, stdin) => connection.runRemote(step, { ...options, stdin }))
        } finally {
          insideBatch = false
        }
      }
      if (!insideBatch) trips.push(tripOf(command))
      calls.push({ argv: [...command], stdin: options?.stdin })
      if (command[3] === "tend-preflight") return result(0)
      if (command.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (command.includes("tend-user-home-probe")) {
        return result(0, passwdRecord)
      }
      if (command[3] === "tend-remote-state-authority") {
        return result(0, `${typeof authority === "function" ? authority() : authority}-v1\n`)
      }
      if (command[3] === "tend-root-inspect") return rootInspection
      if (command[3] === "tend-gate-inspect") return legacyFence !== "empty" && legacyFence !== "prepared" && command[4]!.startsWith("/tmp/tend-daemon-") ? result(1) : result(0)
      if (command[3] === "tend-lock-inspect") {
        return result(0, heldTokens.has(command[7]!) ? "mine\n" : "missing\n")
      }
      if (command[3] === "tend-legacy-fence-observe") {
        return observationFails || leftovers !== undefined ? result(1) : result(0, `${legacyFenceObservation[legacyFence]}\n`)
      }
      if (command[3] === "tend-legacy-fence-survey") {
        return result(0, ["legacy-fence-residue-v1", ...(leftovers?.names ?? [])].map(line => `${line}\n`).join(""))
      }
      if (command[3] === "tend-legacy-fence-recover") {
        if (leftovers?.ownerAlive === true) return result(1)
        if (leftovers?.kind === "post-seal") legacyFence = "sealed"
        leftovers = undefined
        return result(0, "recovered-v1\n")
      }
      if (command[3] === "tend-legacy-gate-seal") {
        if (legacyFence !== "empty" || leftovers !== undefined) return result(1)
        if (sealRefusedBeforeAnchor) {
          legacyFence = "prepared"
          return result(1)
        }
        legacyFence = sealAnswerLost ? "lock-sealed" : "sealed-anchored"
        return sealAnswerLost ? result(255, "", "Connection to dev-brian closed by remote host.\n") : result(0, "sealed-v1\n")
      }
      if (command[3] === "tend-legacy-fence-forward") {
        if (legacyFence !== "lock-sealed") return result(1)
        legacyFence = "sealed-anchored"
        return result(0, "sealed-v1\n")
      }
      if (command[3] === "tend-legacy-fence-clean") {
        if ((legacyFence !== "sealed-anchored" && legacyFence !== "sealed") || leftovers !== undefined) return result(1)
        legacyFence = "sealed"
        return result(0, "clean-v1\n")
      }
      if (command[3] === "tend-lock-recover") return result(0)
      if (command[3] === "tend-recovery-mutation-check") {
        return recoveryMutationAnswer()
      }
      if (command[3] === "tend-gc") return gcAnswer(options?.signal)
      if (command[3] === "tend-recovery-previous-inspect") return inspectAnswer()
      if (command[3] === "tend-recover") return recoverAnswer()
      if (command[3] === "tend-previous-build-orphans") return result(0, "previous-build-orphans-cleared-v1\n")
      const response = answer(command, options?.stdin)
      return command[3] === "tend-start" &&
        response.exitCode === 0 &&
        response.stdout === ""
        ? { ...response, stdout: "4242\n" }
        : response
    },
    spawnRemote: async (argv) => {
      calls.push({ argv: [...argv], stdin: undefined })
      const token = argv[7]!
      heldTokens.add(token)
      let finish!: (code: number) => void
      const exited = new Promise<number>((resolve) => {
        finish = resolve
      })
      const end = () => {
        heldTokens.delete(token)
        finish(0)
      }
      return { exited, releaseStdin: end, kill: end }
    },
    forward: async (local, remote) => {
      forwards.push([local, remote])
      await forwardAnswer()
    },
    wrapAttach: (command) => command,
  }
  return {
    calls, connection, forwards, batches, trips, ensured: () => ensured,
    legacyFence: () => legacyFence,
    standLegacyFence: (fence: LegacyFence) => { legacyFence = fence },
    loseSealAnswer: () => { sealAnswerLost = true },
    refuseSealBeforeAnchor: () => { sealRefusedBeforeAnchor = true },
    failObservation: () => { observationFails = true },
    standLeftovers: (standing: Leftovers) => { leftovers = standing },
    leftovers: () => leftovers,
    held: () => [...heldTokens],
  }
}

type LegacyFence = "empty" | "prepared" | "lock-sealed" | "sealed-anchored" | "sealed"

/** Another token's names in the legacy root: what a crashed seal leaves before
 * its anchor, or what a crash between a seal and its cleanup leaves beside the
 * sealed pair. Either makes this client's own observation ambiguous. */
type Leftovers = Readonly<{
  kind: "pre-anchor" | "post-seal"
  names: readonly string[]
  ownerAlive: boolean
}>

const otherToken = "c".repeat(32)
const postSealLeftovers = (ownerAlive: boolean): Leftovers => ({
  kind: "post-seal",
  names: [`provision.gate.unsealed-${otherToken}`, `provision.owner-${otherToken}`],
  ownerAlive,
})
const preAnchorLeftovers = (ownerAlive: boolean): Leftovers => ({
  kind: "pre-anchor",
  names: [`provision.gate.sealed-v1.incoming-${otherToken}`, `provision.lock.sealed-v1.incoming-${otherToken}`],
  ownerAlive,
})

const legacyFenceObservation: Readonly<Record<LegacyFence, string>> = {
  empty: "legacy-v1",
  prepared: "prepared-v1",
  "lock-sealed": "lock-sealed-v1",
  "sealed-anchored": "sealed-v1",
  sealed: "sealed-v1",
}

const options = (
  connection: SshConnection,
  readRuntime: () => Promise<Uint8Array<ArrayBuffer>>,
) => {
  let reading:
    | Promise<{
        runtime: Uint8Array<ArrayBuffer>
        runtimeArchive: Uint8Array<ArrayBuffer>
        daemonBundle: Uint8Array<ArrayBuffer>
      }>
    | undefined
  const readArtifacts = () =>
    (reading ??= (async () => {
      const runtime = await readRuntime()
      return {
        runtime,
        runtimeArchive: Bun.gzipSync(runtime),
        daemonBundle: new TextEncoder().encode("daemon bundle"),
      }
    })())
  return {
    scope: provisionerScope,
    connection,
    buildId: "0.1.8",
    cutoverFloor: "0.1.0",
    bunVersion: "1.3.5",
    localSocketPath: "/tmp/tend-ssh-501/remote.sock",
    readArtifactDescriptor: async () => {
      const artifacts = await readArtifacts()
      return describeLinuxArtifact(artifacts)
    },
    readRuntimeArchive: async () => (await readArtifacts()).runtimeArchive,
    readDaemonBundle: async () => (await readArtifacts()).daemonBundle,
    openUpdateHold: async () => ({
      alive: () => true,
      commit: async () => {},
      close: async () => {},
    }),
    ...fakeClock(),
    log: silentLog,
    converging: () => {},
    leaseOpen: () => false, randomId: sequentialIds(),
  }
}

const fakeClock = () => {
  const clock = testClock({ startsAt: 0 })
  return { sleep: clock.advance, now: clock.now, timers: clock.timers }
}

const silentLog = { info: () => {}, warn: () => {}, error: () => {} }

const freshManagedFixture = (failure?: "linger" | "manager" | "candidate" | "migration" | "start" | "proof" | "clear" | "intent", initialAuthority: "fresh" | "legacy" | "persistent" = "fresh", initialIntent = false, grantAuthority?: { version: 1; machineId: string; installationId: string; capabilityDigest: string }) => {
  let fault = failure
  let authority: "fresh" | "legacy" | "persistent" = initialAuthority
  let transientStarted = false
  let persistentStarts = 0
  let unit: "inactive/dead" | "active/running" | "failed/failed" = initialAuthority === "persistent" ? "failed/failed" : "inactive/dead"
  let freshIntent = initialIntent
  let freshIntentText: string | undefined
  let clearAttempts = 0
  const fake = fakeConnection((argv, stdin) => {
    if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
    if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
    if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
    if (argv[0] === "curl") {
      if (authority === "persistent") return persistentStarts > (fault === "proof" ? 1 : 0) ? result(0, health()) : result(7)
      return transientStarted ? result(0, health()) : result(7)
    }
    if (argv[0] === "loginctl") return fault === "linger" ? result(1) : result(0, "yes\n")
    if (argv[3] === "tend-managed-fresh-intent") {
      if (fault === "intent" && argv[4] !== "clear") return result(1)
      if (argv[4] === "clear") {
        if (fault === "clear" && ++clearAttempts === 1) return result(1)
        freshIntent = false
        freshIntentText = undefined
        return result(0, "cleared-v1\n")
      }
      if (!freshIntent) return result(0, "missing-v1\n")
      if (argv[4] === "read") return result(0, freshIntentText ?? "")
      const exact = argv[4] !== "observe" || freshIntentText === undefined ||
        new Bun.CryptoHasher("sha256").update(freshIntentText).digest("hex") === argv[8]
      return exact ? result(0, "present-v1\n") : result(1)
    }
    if (argv[3] === "tend-maintenance-publish-private" && argv[4]?.endsWith("/managed-fresh-cutover-v1.intent")) {
      freshIntent = true
      freshIntentText = typeof stdin === "string" ? stdin : new TextDecoder().decode(stdin)
    }
    if (argv.includes("show-environment")) return fault === "manager" ? result(1) : result(0)
    if (argv[3] === "tend-user-service-unit-proof") return result(0, installedUnitAnswer("current"))
    if (argv[3] === "tend-user-service-install" && fault === "candidate") return result(1)
    if (argv[3] === "tend-active-generation-proof") {
      return result(0, `active-generation-v1\nruntime ${defaultDescriptor.runtime.sha256} ${defaultDescriptor.runtime.bytes}\ndaemon ${defaultDescriptor.daemonBundle.sha256} ${defaultDescriptor.daemonBundle.bytes}\n`)
    }
    if (argv[3] === "tend-persistent-active-custody") {
      return result(0, `persistent-active-custody-v1\nactive-runtime ${defaultDescriptor.runtime.sha256} ${defaultDescriptor.runtime.bytes}\nactive-daemon ${defaultDescriptor.daemonBundle.sha256} ${defaultDescriptor.daemonBundle.bytes}\nstart-intent none\nprevious none\n`)
    }
    if (argv.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) {
      const [active, sub] = unit.split("/")
      return result(0, `UnitFileState=enabled\nLoadState=loaded\nFragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service\nDropInPaths=\nNeedDaemonReload=no\nActiveState=${active}\nSubState=${sub}\nMainPID=${unit === "active/running" ? "4242" : "0"}\n`)
    }
    if (argv.includes("--tend-remote-state-migration-v1")) {
      if (fault === "migration") return result(1)
      authority = "persistent"
      transientStarted = false
      return result(0, "tend-remote-state-migration-v1 published\n")
    }
    const retired = () => fake.legacyFence() === "sealed-anchored" || fake.legacyFence() === "sealed"
    if (argv[3] === "tend-user-service-retired-fence") return retired() ? result(0, "reconstructed-v1\n") : result(1)
    if (argv.includes("systemctl") && argv.includes("start")) {
      if (fault === "start" || !retired()) {
        unit = "failed/failed"
        return result(1, "", "Job for dev.michiadas.tend.daemon.service failed because the control process exited with error code.\n")
      }
      unit = "active/running"
      persistentStarts += 1
    }
    if (argv[3] === "tend-maintenance-stop-legacy") transientStarted = false
    if (argv[3] === "tend-start") { transientStarted = true; authority = "legacy" }
    if (argv[3] === "tend-artifact-state") return result(2)
    return result(0)
  }, result(2), () => result(0), () => {}, () => authority)
  const provisioner = createRemoteDaemonProvisioner({
    ...options(fake.connection, async () => defaultRuntime),
    managedFresh: true,
    ...(grantAuthority === undefined ? {} : { readHomeGrantAuthority: async () => grantAuthority }),
  })
  return { fake, provisioner, authority: () => authority, transientStarted: () => transientStarted, persistentStarts: () => persistentStarts, freshIntent: () => freshIntent, clearFailure: () => { fault = undefined } }
}

test("ordinary fresh managed SSH converges once to an inert persistent service with no phone door; restart adopts it", async () => {
  const { fake, provisioner, authority, freshIntent } = freshManagedFixture()
  const first = provisioner.deploy()
  const second = provisioner.deploy()
  expect(second).toBe(first)
  await expect(first).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(fake.calls.filter(call => call.argv[3] === "tend-user-service-install")).toHaveLength(1)
  expect(fake.calls.some(call => call.argv.includes("--tend-remote-state-migration-v1"))).toBe(true)
  expect(fake.calls.some(call => call.argv.some(word => /gateway\.json|relay\.url|machine-endpoint/.test(word)))).toBe(false)
  expect(fake.forwards).toHaveLength(1)
  expect(authority()).toBe("persistent")
  const intentWrite = fake.calls.findIndex(call => call.argv[3] === "tend-maintenance-publish-private" && call.argv[4]?.endsWith("/managed-fresh-cutover-v1.intent"))
  const transientStart = fake.calls.findIndex(call => call.argv[3] === "tend-start")
  expect(intentWrite).toBeGreaterThanOrEqual(0)
  expect(intentWrite).toBeLessThan(transientStart)
  expect(freshIntent()).toBe(false)
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(fake.calls.filter(call => call.argv[3] === "tend-user-service-install")).toHaveLength(1)
})

test("an exact managed persistent service reconnects by proving health and reopening the forward", async () => {
  const { fake, provisioner } = freshManagedFixture()
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  fake.calls.splice(0)
  fake.forwards.splice(0)

  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })

  expect(fake.forwards).toHaveLength(1)
  expect(fake.calls.some(call => call.argv[0] === "uname")).toBe(false)
  expect(fake.calls.some(call => call.argv.includes("tend-user-home-probe"))).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-preflight")).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-active-generation-proof")).toBe(true)
  expect(fake.calls.some(call => call.argv[0] === "curl")).toBe(true)
})

test("a link that cannot carry the reconnect proof is reported unreachable, never answered with a full deploy", async () => {
  const { fake } = freshManagedFixture()
  let linkDown = false
  const connection: SshConnection = {
    ...fake.connection,
    ensureMaster: async (signal) => {
      if (linkDown) throw new MachineUnavailable({ machineId: fake.connection.id })
      return fake.connection.ensureMaster(signal)
    },
  }
  const provisioner = createRemoteDaemonProvisioner({ ...options(connection, async () => defaultRuntime), managedFresh: true })
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  fake.calls.splice(0)
  fake.forwards.splice(0)

  linkDown = true
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fake.calls).toEqual([])
  expect(fake.forwards).toEqual([])

  linkDown = false
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(fake.calls.some(call => call.argv[0] === "uname")).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-user-service-install")).toBe(false)
  expect(fake.forwards).toHaveLength(1)
})

test("a run of failed deploys says it stopped once, and again only after a deploy lands", async () => {
  const { fake } = freshManagedFixture()
  let linkDown = false
  const log = recordingLog()
  const connection: SshConnection = {
    ...fake.connection,
    ensureMaster: async (signal) => {
      if (linkDown) throw new MachineUnavailable({ machineId: fake.connection.id })
      return fake.connection.ensureMaster(signal)
    },
  }
  const provisioner = createRemoteDaemonProvisioner({ ...options(connection, async () => defaultRuntime), managedFresh: true, log })
  await provisioner.deploy()
  linkDown = true
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  linkDown = false
  await provisioner.deploy()
  linkDown = true
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)

  expect(log.lines.map(({ message }) => message)).toEqual([
    "Deployed the Tend daemon to dev-brian in 0 ms.",
    "The Tend daemon deploy to dev-brian stopped after 0 ms.",
    "Reconnected the Tend daemon to dev-brian in 0 ms.",
    "The Tend daemon deploy to dev-brian stopped after 0 ms.",
  ])
})

test("a deploy asked for while Tend is switching builds is refused before it touches the machine", async () => {
  const { fake } = freshManagedFixture()
  let lease = true
  const provisioner = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true, leaseOpen: () => lease })
  const refused = await provisioner.deploy().catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(MachineUnavailable)
  expect(((refused as MachineUnavailable).cause as Error).message).toBe("Tend is switching builds.")
  expect(provisioner.deploying()).toBe(false)
  expect(fake.calls).toEqual([])
  lease = false
  const deploying = provisioner.deploy()
  expect(provisioner.deploying()).toBe(true)
  await expect(deploying).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(provisioner.deploying()).toBe(false)
})

test.each(["linger", "manager"] as const)("a missing %s prerequisite refuses fresh persistence without a privilege step", async (missing) => {
  const { fake, provisioner, freshIntent, clearFailure, authority } = freshManagedFixture(missing)
  await expect(provisioner.deploy()).rejects.toThrow(missing === "linger" ? /linger enabled/ : /systemd user manager/)
  expect(fake.calls.some(call => call.argv[0] === "sudo")).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-user-service-install")).toBe(false)
  expect(fake.forwards).toEqual([])
  expect(freshIntent()).toBe(true)
  /* The first attempt now left a healthy transient behind. The next resolve
   * must not mistake that legacy authority for a completed managed install. */
  const next = await provisioner.deploy().catch((error: unknown) => error)
  expect(next).toBeInstanceOf(Error)
  expect((next as Error).message).toMatch(missing === "linger" ? /linger enabled/ : /systemd user manager/)
  expect(fake.forwards).toEqual([])
  clearFailure()
  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(authority()).toBe("persistent")
  expect(freshIntent()).toBe(false)
})

test("a bona fide legacy transient without a fresh intent keeps its existing no-phone behavior", async () => {
  const { fake, provisioner, freshIntent } = freshManagedFixture(undefined, "legacy")
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(freshIntent()).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-maintenance-publish-private")).toBe(false)
})

test("an exact fresh intent left before transient convergence is reused without a second publication", async () => {
  const { fake, provisioner, freshIntent } = freshManagedFixture(undefined, "fresh", true)
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(fake.calls.some(call => call.argv[3] === "tend-maintenance-publish-private" && call.argv[4]?.endsWith("/managed-fresh-cutover-v1.intent"))).toBe(false)
  expect(freshIntent()).toBe(false)
})

test("a home grant verifier is staged before the transient stops, without a raw token or a phone endpoint", async () => {
  const authority = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), capabilityDigest: "f".repeat(64) }
  const { fake, provisioner } = freshManagedFixture(undefined, "fresh", false, authority)
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const publication = fake.calls.findIndex(call => call.argv[3] === "tend-maintenance-publish-private" && call.argv[4]?.endsWith("/machine-grant-authority-v1.json"))
  const stopped = fake.calls.findIndex(call => call.argv[3] === "tend-maintenance-stop-legacy")
  expect(publication).toBeGreaterThanOrEqual(0)
  expect(publication).toBeLessThan(stopped)
  expect(String(fake.calls[publication]!.stdin)).toContain(authority.capabilityDigest)
  expect(String(fake.calls[publication]!.stdin)).not.toContain("b".repeat(64))
  expect(fake.calls.some(call => call.argv.some(word => /machine-endpoint-v2\.json|gateway\.json|relay\.url/.test(word)))).toBe(false)
})

test("a malformed saved fresh intent refuses before transient mutation or client admission", async () => {
  const { fake, provisioner } = freshManagedFixture("intent")
  const refusal = await provisioner.deploy().catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(MachineUnavailable)
  expect((refusal as MachineUnavailable).cause).toHaveProperty("message", "The managed fresh cutover intent is missing its exact owner or expected content.")
  expect(fake.calls.some(call => call.argv[3] === "tend-start")).toBe(false)
  expect(fake.forwards).toEqual([])
})

test("a rejected state publication restores the exact transient service and returns no client", async () => {
  const { fake, provisioner, transientStarted, authority } = freshManagedFixture("migration")
  const failure = await provisioner.deploy().catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect((failure as MachineUnavailable).cause).toHaveProperty("message", "The fresh managed state migration was refused.")
  expect(fake.calls.some(call => call.argv[3] === "tend-maintenance-stop-legacy")).toBe(true)
  expect(fake.calls.filter(call => call.argv[3] === "tend-start")).toHaveLength(2)
  expect(transientStarted()).toBe(true)
  expect(authority()).toBe("legacy")
  expect(fake.forwards).toEqual([])
})

test("every lock holder's token is drawn from the injected randomness", async () => {
  const { fake } = freshManagedFixture()
  let drawn = 0
  const randomId = () => `0000000a-0000-4000-8000-${(++drawn).toString(16).padStart(12, "0")}`
  const provisioner = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true, randomId })
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const tokens = fake.calls.filter(call => call.argv[3] === "tend-lock-holder").map(call => call.argv[7])
  expect(tokens.length).toBeGreaterThan(0)
  for (const token of tokens) expect(token).toMatch(/^0000000a000040008000[0-9a-f]{12}$/)
})

test("a fresh cutover seals the legacy gate under both holders before the transient stops, and cleans the retired fence after the start", async () => {
  const { fake, provisioner } = freshManagedFixture()
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const at = (found: (argv: readonly string[]) => boolean) => fake.calls.findIndex(call => found(call.argv))
  const holders = fake.calls.map((call, index) => ({ call, index })).filter(({ call }) => call.argv[3] === "tend-lock-holder")
  const seal = at(argv => argv[3] === "tend-legacy-gate-seal")
  const stop = at(argv => argv[3] === "tend-maintenance-stop-legacy")
  const migration = at(argv => argv.includes("--tend-remote-state-migration-v1"))
  const start = at(argv => argv.includes("systemctl") && argv.includes("start"))
  const clean = at(argv => argv[3] === "tend-legacy-fence-clean")
  const sealingHolders = holders.filter(({ index }) => index < seal).slice(-2).map(({ call }) => call.argv[4])
  expect(sealingHolders).toEqual(["/tmp/tend-daemon-1000", "/home/brian/.local/share/dev.michiadas.tend"])
  expect([seal < stop, stop < migration, migration < start, start < clean]).toEqual([true, true, true, true])
  expect(fake.legacyFence()).toBe("sealed")
})

test("a machine left with published persistent state, an unsealed legacy gate and no daemon is sealed and started by the next deploy", async () => {
  const { fake, provisioner, authority, persistentStarts } = freshManagedFixture(undefined, "persistent", true)
  fake.standLegacyFence("empty")
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const seal = fake.calls.findIndex(call => call.argv[3] === "tend-legacy-gate-seal")
  const reconstruct = fake.calls.findIndex(call => call.argv[3] === "tend-user-service-retired-fence")
  expect(seal).toBeGreaterThanOrEqual(0)
  expect(seal).toBeLessThan(reconstruct)
  expect(fake.legacyFence()).toBe("sealed")
  expect(authority()).toBe("persistent")
  expect(persistentStarts()).toBeGreaterThanOrEqual(1)
  expect(fake.forwards).toHaveLength(1)
})

test("a refused state publication after the seal restores the bridge, and the next deploy goes forward on the retired fence alone", async () => {
  const { fake, provisioner, authority, clearFailure } = freshManagedFixture("migration")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fake.legacyFence()).toBe("sealed")
  expect(authority()).toBe("legacy")
  clearFailure()
  fake.calls.splice(0)

  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(authority()).toBe("persistent")
  expect(fake.calls.filter(call => call.argv[3] === "tend-lock-holder").map(call => call.argv[4]))
    .toEqual(["/home/brian/.local/share/dev.michiadas.tend"])
  expect(fake.calls.some(call => call.argv[3] === "tend-legacy-gate-seal")).toBe(false)
  expect(fake.calls.some(call => call.argv[3] === "tend-start")).toBe(false)
  expect(fake.forwards).toHaveLength(1)
})

test("a refused persistent start after the seal is retried forward by the next deploy, never by a transient", async () => {
  const { fake, provisioner, authority, clearFailure } = freshManagedFixture("start")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(AggregateError)
  expect(fake.legacyFence()).toBe("sealed")
  clearFailure()
  fake.calls.splice(0)

  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(authority()).toBe("persistent")
  expect(fake.calls.some(call => call.argv[3] === "tend-start")).toBe(false)
  expect(fake.forwards).toHaveLength(1)
})

test("a seal whose answer is lost after the lock is tombstoned is completed forward before the transient stops", async () => {
  const { fake, provisioner } = freshManagedFixture()
  fake.loseSealAnswer()
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const forward = fake.calls.findIndex(call => call.argv[3] === "tend-legacy-fence-forward")
  const stop = fake.calls.findIndex(call => call.argv[3] === "tend-maintenance-stop-legacy")
  expect(forward).toBeGreaterThanOrEqual(0)
  expect(forward).toBeLessThan(stop)
  expect(fake.legacyFence()).toBe("sealed")
})

const named = (fake: { calls: ReadonlyArray<{ argv: readonly string[] }> }, name: string) =>
  fake.calls.findIndex(call => call.argv[3] === name)
const persistentRoot = "/home/brian/.local/share/dev.michiadas.tend"

test("a crash between another deploy's seal and its cleanup is recovered forward, and the fresh machine cuts over on the retired fence alone", async () => {
  const { fake, provisioner, authority, clearFailure } = freshManagedFixture("migration")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fake.legacyFence()).toBe("sealed")
  fake.standLeftovers(postSealLeftovers(false))
  clearFailure()
  fake.calls.splice(0)

  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const recover = named(fake, "tend-legacy-fence-recover")
  const firstHolder = named(fake, "tend-lock-holder")
  expect(recover).toBeGreaterThanOrEqual(0)
  expect(recover).toBeLessThan(firstHolder)
  expect(fake.leftovers()).toBeUndefined()
  expect(fake.calls.filter(call => call.argv[3] === "tend-lock-holder").map(call => call.argv[4])).toEqual([persistentRoot])
  expect(named(fake, "tend-legacy-gate-seal")).toBe(-1)
  expect(authority()).toBe("persistent")
})

test("leftovers whose owner may still run are left untouched, and the refusal names them and their directory before any holder or stop", async () => {
  const { fake, provisioner, clearFailure } = freshManagedFixture("migration")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  fake.standLeftovers(postSealLeftovers(true))
  clearFailure()
  fake.calls.splice(0)

  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  const refused = await afterRestart.deploy().catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(MachineUnavailable)
  const detail = String(failureDetail(refused))
  expect(detail).toContain("/tmp/tend-daemon-1000")
  expect(detail).toContain(`provision.gate.unsealed-${otherToken}`)
  expect(detail).toContain(`provision.owner-${otherToken}`)
  expect(fake.leftovers()).toEqual(postSealLeftovers(true))
  for (const name of ["tend-lock-holder", "tend-legacy-gate-seal", "tend-maintenance-stop-legacy"]) expect(named(fake, name)).toBe(-1)
})

test("a crashed seal's temporaries beside the empty gate are abandoned before this deploy seals, so its cutover can observe the fence", async () => {
  const { fake, provisioner, authority } = freshManagedFixture()
  fake.standLeftovers(preAnchorLeftovers(false))
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  const recover = named(fake, "tend-legacy-fence-recover")
  expect(recover).toBeGreaterThanOrEqual(0)
  expect(recover).toBeLessThan(named(fake, "tend-legacy-gate-seal"))
  expect(fake.legacyFence()).toBe("sealed")
  expect(authority()).toBe("persistent")
})

test("a seal refused before its anchor releases the legacy holder the ordinary way, never through the sealed cleanup", async () => {
  const { fake, provisioner } = freshManagedFixture()
  fake.refuseSealBeforeAnchor()
  const refused = await provisioner.deploy().catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(MachineUnavailable)
  expect(fake.legacyFence()).toBe("prepared")
  expect(named(fake, "tend-legacy-fence-clean")).toBe(-1)
  expect(String(failureDetail(refused))).not.toContain("remains fenced")
  expect(fake.held()).toEqual([])
})

test("a shutdown during the sealed cutover still releases the legacy holder through the retired-fence cleanup", async () => {
  const { fake } = freshManagedFixture()
  let stopping: Promise<void> | undefined
  const connection: SshConnection = {
    ...fake.connection,
    runRemote: (argv, runOptions) => {
      if (stopping === undefined && transactionCommandArgv(argv).includes("--tend-remote-state-migration-v1")) stopping = provisioner.stop()
      return fake.connection.runRemote(argv, runOptions)
    },
  }
  const provisioner = createRemoteDaemonProvisioner({ ...options(connection, async () => defaultRuntime), managedFresh: true })
  await expect(provisioner.deploy()).rejects.toBeDefined()
  await stopping
  expect(stopping).toBeDefined()
  expect(fake.held()).toEqual([])
  expect(fake.legacyFence()).toBe("sealed")
})

const persistentFenceStandings: ReadonlyArray<readonly [string, (fake: ReturnType<typeof fakeConnection>) => void]> = [
  ["a clean sealed pair", () => {}],
  ["a legacy fence observation that fails", fake => fake.failObservation()],
  ["another token's leftovers whose owner may still run", fake => fake.standLeftovers(postSealLeftovers(true))],
  ["another token's abandoned leftovers", fake => fake.standLeftovers(postSealLeftovers(false))],
]
for (const [label, stand] of persistentFenceStandings) {
  test(`a healthy persistent machine with ${label} is deployed after a restart and reconnected with no holder, seal or stop`, async () => {
    const { fake, provisioner } = freshManagedFixture()
    await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
    stand(fake)
    fake.calls.splice(0)

    const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
    await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
    await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })

    expect(fake.forwards.length).toBeGreaterThanOrEqual(3)
    expect(named(fake, "tend-legacy-fence-observe")).toBeGreaterThanOrEqual(0)
    for (const name of ["tend-lock-holder", "tend-legacy-gate-seal", "tend-legacy-fence-recover", "tend-maintenance-stop-legacy"]) {
      expect(named(fake, name)).toBe(-1)
    }
    expect(fake.calls.some(call => call.argv.includes("systemctl") && call.argv.includes("stop"))).toBe(false)
  })
}

const persistentWithLeftovers = async (failing: string, failure: () => SshCommandResult) => {
  const { fake, provisioner } = freshManagedFixture()
  await expect(provisioner.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  fake.standLeftovers(postSealLeftovers(true))
  const connection: SshConnection = {
    ...fake.connection,
    runRemote: async (argv, runOptions) => transactionCommandArgv(argv)[3] === failing
      ? failure()
      : fake.connection.runRemote(argv, runOptions),
  }
  const afterRestart = createRemoteDaemonProvisioner({ ...options(connection, async () => defaultRuntime), managedFresh: true })
  return afterRestart.deploy().catch((error: unknown) => error)
}

test("a transient failure while preparing the persistent fence keeps its own words, with no blame on leftovers standing beside it", async () => {
  const sshDropped = new Error("Connection to dev-brian closed by remote host.")
  const refused = await persistentWithLeftovers("tend-user-service-runtime", () => { throw sshDropped })
  expect(refused).toBeInstanceOf(MachineUnavailable)
  expect((refused as MachineUnavailable).reason).toBeUndefined()
  expect((refused as MachineUnavailable).cause).toBe(sshDropped)
  expect(String(failureDetail(refused))).not.toContain("Leftover files")
})

test("a refused fence step keeps its own words first and names the leftovers in their directory after them", async () => {
  const refused = await persistentWithLeftovers("tend-user-service-retired-fence", () => result(1))
  expect(refused).toBeInstanceOf(MachineUnavailable)
  const detail = String(failureDetail(refused))
  expect(detail).toContain("The current client provision fence was refused. Leftover files")
  expect(detail).toContain("/tmp/tend-daemon-1000")
  expect(detail).toContain(`provision.owner-${otherToken}`)
})

test("an unreadable provision lock is refused in words true for both taking and releasing it", async () => {
  const { fake } = freshManagedFixture()
  const connection: SshConnection = {
    ...fake.connection,
    runRemote: async (argv, runOptions) => transactionCommandArgv(argv)[3] === "tend-lock-inspect"
      ? result(1)
      : fake.connection.runRemote(argv, runOptions),
  }
  const refused = await createRemoteDaemonProvisioner({ ...options(connection, async () => defaultRuntime), managedFresh: true })
    .deploy().catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(AggregateError)
  const details = (refused as AggregateError).errors.map(member => String(failureDetail(member)))
  expect(details.length).toBeGreaterThan(0)
  for (const detail of details) {
    expect(detail).toContain("The provision lock at /tmp/tend-daemon-1000/provision.lock is not in a state Tend can read")
    expect(detail).not.toContain("The deploy could not take")
  }
})

test("a pending cutover started by another build refuses by naming both builds and the way forward, before any holder, seal or stop", async () => {
  const { fake, provisioner, clearFailure } = freshManagedFixture("migration")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fake.legacyFence()).toBe("sealed")
  clearFailure()
  fake.calls.splice(0)

  const nextRuntime = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 9])
  const nextBuild = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => nextRuntime), managedFresh: true, buildId: "0.1.9" })
  const refused = await nextBuild.deploy().catch((error: unknown) => error)
  expect(refused).toBeInstanceOf(MachineUnavailable)
  const detail = String(failureDetail(refused))
  expect(detail).toContain("started by Tend 0.1.8")
  expect(detail).toContain("this is Tend 0.1.9")
  expect(detail).toContain("Tend does not carry a pending cutover to another build")
  expect(detail).toContain("Run Tend 0.1.8 once to finish the cutover")
  for (const name of ["tend-lock-holder", "tend-legacy-gate-seal", "tend-maintenance-stop-legacy"]) expect(named(fake, name)).toBe(-1)

  fake.calls.splice(0)
  const sameBuild = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(sameBuild.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
})

test("a rejected inert candidate never stops the healthy transient or publishes a client", async () => {
  const { fake, provisioner, transientStarted, authority } = freshManagedFixture("candidate")
  await expect(provisioner.deploy()).rejects.toThrow(/persistent candidate/)
  expect(fake.calls.some(call => call.argv[3] === "tend-maintenance-stop-legacy")).toBe(false)
  expect(transientStarted()).toBe(true)
  expect(authority()).toBe("legacy")
  expect(fake.forwards).toEqual([])
})

test("a failed persistent start after migration restores only the published authority and reports both failures", async () => {
  const { fake, provisioner, authority } = freshManagedFixture("start")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(AggregateError)
  expect(authority()).toBe("persistent")
  expect(fake.calls.filter(call => call.argv[3] === "tend-start")).toHaveLength(1)
  expect(fake.forwards).toEqual([])
})

test("a refused persistent start says what the machine answered, for the setup and for its restore", async () => {
  const { provisioner } = freshManagedFixture("start")
  const failure = await provisioner.deploy().catch((error: unknown) => error)
  expect(failure).toBeInstanceOf(AggregateError)
  const causes = (failure as AggregateError).errors.map(member => String((member as MachineUnavailable).cause))
  expect(causes).toHaveLength(2)
  for (const cause of causes) {
    expect(cause).toContain("start dev.michiadas.tend.daemon.service")
    expect(cause).toContain("exited 1: Job for dev.michiadas.tend.daemon.service failed because the control process exited with error code.")
  }
})

test("a failed first persistent proof retries the published owner but does not admit a client", async () => {
  const { fake, provisioner, authority, persistentStarts } = freshManagedFixture("proof")
  await expect(provisioner.deploy()).rejects.toThrow(/persistent service/)
  expect(authority()).toBe("persistent")
  expect(persistentStarts()).toBe(2)
  expect(fake.forwards).toEqual([])
})

test("an interrupted post-proof intent retirement is finished on persistent restart adoption", async () => {
  const { fake, provisioner, authority, freshIntent } = freshManagedFixture("clear")
  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(authority()).toBe("persistent")
  expect(freshIntent()).toBe(true)
  expect(fake.forwards).toEqual([])
  const afterRestart = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime), managedFresh: true })
  await expect(afterRestart.deploy()).resolves.toMatchObject({ machineId: fake.connection.id })
  expect(freshIntent()).toBe(false)
  expect(fake.forwards).toHaveLength(1)
})

const recordingLog = () => {
  const lines: Array<{ level: "info" | "warn" | "error"; message: string; detail?: unknown }> = []
  return {
    lines,
    info: (message: string, detail?: unknown) => { lines.push({ level: "info", message, detail }) },
    warn: (message: string, detail?: unknown) => { lines.push({ level: "warn", message, detail }) },
    error: (message: string, detail?: unknown) => { lines.push({ level: "error", message, detail }) },
  }
}

test("persistent authority adopts the exact system service without legacy provisioning", async () => {
  const calls: string[][] = []
  const forwards: Array<[string, string]> = []
  let descriptorReads = 0
  let runtimeReads = 0
  let bundleReads = 0
  let spawned = 0
  const serviceProof = [
    "UnitFileState=enabled",
    "LoadState=loaded",
    "FragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
    "DropInPaths=",
    "NeedDaemonReload=no",
    "ActiveState=active",
    "SubState=running",
    "MainPID=4242",
  ]
    .map((line) => `${line}\n`)
    .join("")
  const activeIdentity =
    `active-generation-v1\n` +
    `runtime ${defaultDescriptor.runtime.sha256} ${defaultDescriptor.runtime.bytes}\n` +
    `daemon ${defaultDescriptor.daemonBundle.sha256} ${defaultDescriptor.daemonBundle.bytes}\n`
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {},
    runRemote: async (argv) => {
      calls.push([...argv])
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-preflight") return result(0)
      if (argv.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (argv.includes("tend-user-home-probe")) {
        return result(0, passwdRecord)
      }
      if (argv[3] === "tend-remote-state-authority") {
        return result(0, "persistent-v1\n")
      }
      if (
        argv[3] === "tend-user-service-runtime" ||
        argv[3] === "tend-user-service-retired-fence"
      ) {
        return result(0)
      }
      if (argv[0] === "loginctl") return result(0, "yes\n")
      if (argv[3] === "tend-user-service-unit-proof") {
        return result(0, installedUnitAnswer("current"))
      }
      if (
        argv.includes("show-environment") ||
        argv[3] === "tend-daemon-process-receipt"
      ) {
        return result(0)
      }
      if (
        argv.includes(
          "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
        )
      ) {
        return result(0, serviceProof)
      }
      if (argv[3] === "tend-active-generation-proof") {
        return result(0, activeIdentity)
      }
      if (argv[3] === "tend-recovery-mutation-check") return result(0)
      if (argv[0] === "curl") return result(0, health())
      return result(1)
    },
    spawnRemote: async () => {
      spawned += 1
      throw new Error("legacy holder must not start")
    },
    forward: async (local, remote) => {
      forwards.push([local, remote])
    },
    wrapAttach: (command) => command,
  }
  const provisioner = createRemoteDaemonProvisioner({
    ...options(connection, async () => defaultRuntime),
    readArtifactDescriptor: async () => {
      descriptorReads += 1
      return defaultDescriptor
    },
    readRuntimeArchive: async () => {
      runtimeReads += 1
      return defaultRuntimeArchive
    },
    readDaemonBundle: async () => {
      bundleReads += 1
      return defaultDaemonBundle
    },
  })

  await expect(provisioner.deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
  })
  expect(
    calls.flatMap((argv) =>
      [
        "tend-user-home-probe",
        "tend-remote-state-authority",
        "tend-user-service-runtime",
        "tend-user-service-retired-fence",
      ].filter((marker) => argv.includes(marker)),
    ),
  ).toEqual([
    "tend-user-home-probe",
    "tend-remote-state-authority",
    "tend-user-service-runtime",
    "tend-user-service-retired-fence",
  ])
  expect(
    calls.some(
      (argv) =>
        argv.includes("tend-gate-prepare") || argv.includes("tend-start"),
    ),
  ).toBe(false)
  expect({ descriptorReads, runtimeReads, bundleReads, spawned }).toEqual({
    descriptorReads: 1,
    runtimeReads: 0,
    bundleReads: 0,
    spawned: 0,
  })
  expect(forwards).toEqual([
    ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
  ])
  const homeProbe = calls.find((argv) => argv.includes("tend-user-home-probe"))
  expect(homeProbe).toEqual([
    "/bin/sh",
    "-c",
    expect.stringContaining('exec getent passwd "$1"'),
    "tend-user-home-probe",
    "1000",
  ])
  expect(homeProbe?.[2]).not.toContain("$HOME")
})

const localStateCommands = (directory: string) => (argv: readonly string[]): SshCommandResult => {
  const run = Bun.spawnSync(["sh", "-c", argv[2]!, argv[3]!, directory, ...argv.slice(5)])
  return result(run.exitCode, run.stdout.toString(), run.stderr.toString())
}

const STATE_DOCUMENT = "state-document.json"

const remoteStateDirectory = async (files: Record<string, string>): Promise<string> => {
  const directory = await temporary.create("tend-remote-state-")
  await chmod(directory, 0o700)
  for (const [name, contents] of Object.entries(files)) {
    await writeFile(join(directory, name), contents, { mode: 0o600 })
  }
  return directory
}

const stateWrittenBy = (buildId: string, revision: number): string =>
  encodeStateDocumentFile({ ...emptyStateDocument(), revision }, buildId)

const filesIn = async (directory: string): Promise<Record<string, string>> =>
  Object.fromEntries(
    await Promise.all(
      (await readdir(directory)).sort().map(async (name) => [name, await readFile(join(directory, name), "utf8")] as const),
    ),
  )

const ownReservationBodies = new Map(reservationAssignments({ memoryBytes: DAEMON_MEMORY_MIN_BYTES, cpuWeight: DAEMON_CPU_WEIGHT }).map((assignment) => [
  `/run/user/1000/systemd/user.control/dev.michiadas.tend.daemon.service.d/${dropInNameOf(assignment.slice(0, assignment.indexOf("=")))}`,
  `${SET_PROPERTY_HEADER}[Service]\n${assignment}\n`,
]))

const persistentUpgradeFixture = (
  candidateHealth: "ready" | "failed",
  retainedPrevious = false,
  builds = { standing: "0.1.7", selected: "0.1.8" },
  extra: Partial<Parameters<typeof createRemoteDaemonProvisioner>[0]> = {},
) => {
  const oldDaemonBundle = new TextEncoder().encode("older daemon bundle")
  const oldDescriptor = describeLinuxArtifact({
    runtime: defaultRuntime,
    runtimeArchive: defaultRuntimeArchive,
    daemonBundle: oldDaemonBundle,
  })
  const oldGeneration = deriveArtifactGeneration(
    oldDescriptor.runtime.sha256,
    oldDescriptor.daemonBundle.sha256,
  )
  const veryOldDaemonBundle = new TextEncoder().encode("oldest daemon bundle")
  const veryOldDescriptor = describeLinuxArtifact({
    runtime: defaultRuntime,
    runtimeArchive: defaultRuntimeArchive,
    daemonBundle: veryOldDaemonBundle,
  })
  let previousDescriptor = veryOldDescriptor
  const activeIdentity = (current: typeof oldDescriptor) =>
    `active-generation-v1\n` +
    `runtime ${current.runtime.sha256} ${current.runtime.bytes}\n` +
    `daemon ${current.daemonBundle.sha256} ${current.daemonBundle.bytes}\n`
  const serviceProof = (mainPid: string, state: "running" | "stopped" | "failed") =>
    [
      "UnitFileState=enabled",
      "LoadState=loaded",
      "FragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
      `DropInPaths=${dropIns}`,
      "NeedDaemonReload=no",
      ...(state === "stopped"
        ? ["ActiveState=inactive", "SubState=dead"]
        : state === "failed"
          ? ["ActiveState=failed", "SubState=failed"]
          : ["ActiveState=active", "SubState=running"]),
      `MainPID=${mainPid}`,
    ]
      .map((line) => `${line}\n`)
      .join("")
  let healthExit = 7
  let dropIns = ""
  let active: "old" | "candidate" = "old"
  let service: "old" | "candidate" | "stopped" | "failed" = "old"
  let stoppedExit: "clean" | "failure" = "clean"
  let rolledBack = false
  let startIntent: string | undefined
  let previousPath = "/tmp/tend-daemon-1000/active.previous-0123456789abcdef"
  let candidateWroteState = false
  let clearIntentFails = false
  let remoteState: (argv: readonly string[]) => SshCommandResult = () => result(0, "state-before-v1\nwritten-by none\n")
  const lifecycle: string[] = []
  const fake = fakeConnection(
    (argv) => {
      if (argv[0] === "cat" && ownReservationBodies.has(argv.at(-1) ?? "")) {
        return result(0, ownReservationBodies.get(argv.at(-1)!)!)
      }
      if (argv[3] === "tend-state-before-inspect") {
        lifecycle.push("inspect-state")
        return remoteState(argv)
      }
      if (argv[3] === "tend-state-before-restore") {
        lifecycle.push("restore-state")
        return remoteState(argv)
      }
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") {
        return result(0, "x86_64\n")
      }
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (
        argv[3] === "tend-user-service-runtime" ||
        argv[3] === "tend-user-service-retired-fence" ||
        argv.includes("show-environment") ||
        argv[3] === "tend-daemon-process-receipt"
      ) {
        return result(0)
      }
      if (argv[3] === "tend-user-service-unit-proof") {
        return result(0, installedUnitAnswer("current"))
      }
      if (argv[0] === "loginctl") return result(0, "yes\n")
      if (
        argv.includes(
          "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
        )
      ) {
        if (service === "stopped" || service === "failed") return result(0, serviceProof("0", service))
        return result(
          0,
          serviceProof(
            service === "candidate" ? "4343" : rolledBack ? "5252" : "4242",
            "running",
          ),
        )
      }
      if (argv[3] === "tend-active-generation-proof") {
        return result(
          0,
          activeIdentity(active === "candidate" ? defaultDescriptor : oldDescriptor),
        )
      }
      if (argv[3] === "tend-persistent-active-custody") {
        const current = active === "candidate" ? defaultDescriptor : oldDescriptor
        return result(
          0,
          `persistent-active-custody-v1\n` +
            `active-runtime ${current.runtime.sha256} ${current.runtime.bytes}\n` +
            `active-daemon ${current.daemonBundle.sha256} ${current.daemonBundle.bytes}\n` +
            `start-intent ${startIntent ?? "none"}\n` +
            (retainedPrevious
              ? `previous ${previousPath.slice(previousPath.lastIndexOf("/") + 1)}\n` +
                `previous-runtime ${previousDescriptor.runtime.sha256} ${previousDescriptor.runtime.bytes}\n` +
                `previous-daemon ${previousDescriptor.daemonBundle.sha256} ${previousDescriptor.daemonBundle.bytes}\n`
              : `previous none\n`),
        )
      }
      if (argv[0] === "curl") {
        if (service === "stopped" || service === "failed") return result(7)
        if (service === "candidate" && candidateHealth === "failed") {
          return result(healthExit, "", healthExit === 28 ? "curl: (28) Operation timed out" : "")
        }
        if (service === "candidate") lifecycle.push("prove")
        if (service === "old" && rolledBack) lifecycle.push("rollback-proof")
        return result(
          0,
          health(
            service === "candidate" ? builds.selected : builds.standing,
            service === "candidate" ? defaultGeneration : oldGeneration,
          ),
        )
      }
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-active-move-previous") {
        retainedPrevious = true
        previousDescriptor = oldDescriptor
        previousPath = argv[5]!
        return result(0)
      }
      if (argv[3] === "tend-active-promote") {
        active = "candidate"
        lifecycle.push("publish")
        return result(0)
      }
      if (argv[3] === "tend-active-start-intent-mark") {
        startIntent = argv[7]!
        lifecycle.push("intent")
        return result(0, "start-intent-v1\n")
      }
      if (argv[3] === "tend-active-start-intent-clear") {
        if (clearIntentFails) {
          clearIntentFails = false
          lifecycle.push("clear-intent-failed")
          return result(1)
        }
        startIntent = undefined
        lifecycle.push("clear-intent")
        return result(0, "start-intent-cleared-v1\n")
      }
      if (
        argv.includes("systemctl") &&
        argv.includes("restart") &&
        argv.includes("dev.michiadas.tend.daemon.service")
      ) {
        service = "candidate"
        lifecycle.push("restart")
        return result(0)
      }
      if (
        argv.includes("systemctl") &&
        argv.includes("stop") &&
        argv.includes("dev.michiadas.tend.daemon.service")
      ) {
        service = service === "failed" || stoppedExit === "failure" ? "failed" : "stopped"
        lifecycle.push("stop")
        return result(0)
      }
      if (argv[3] === "tend-active-restore") {
        active = "old"
        lifecycle.push("restore")
        return result(0, "restored-v1\n")
      }
      if (
        argv.includes("systemctl") &&
        argv.includes("start") &&
        argv.includes("dev.michiadas.tend.daemon.service")
      ) {
        service = active
        if (active === "candidate") candidateWroteState = true
        if (active === "old") rolledBack = true
        lifecycle.push("start")
        return result(0)
      }
      if (argv[3] === "tend-active-clean-previous") {
        retainedPrevious = false
        lifecycle.push("clean")
        return result(0)
      }
      if (argv[3] === "tend-start" || argv[3] === "tend-retire") {
        throw new Error("persistent authority must stay owned by systemd")
      }
      return result(0)
    },
    result(0),
    () => result(0),
    () => {
      lifecycle.push("forward")
    },
    "persistent",
    () => result(0, "valid\n"),
    () => result(startIntent !== undefined || retainedPrevious ? 2 : 0),
  )
  const provisioner = createRemoteDaemonProvisioner({
    ...options(fake.connection, async () => defaultRuntime),
    buildId: builds.selected,
    readArtifactDescriptor: async () => defaultDescriptor,
    readRuntimeArchive: async () => defaultRuntimeArchive,
    readDaemonBundle: async () => defaultDaemonBundle,
    openUpdateHold: async () => ({
      alive: () => true,
      commit: async () => {},
      close: async () => {},
    }),
    ...extra,
  })
  return {
    fake,
    lifecycle,
    provisioner,
    candidateWroteState: () => candidateWroteState,
    predecessorRetained: () => retainedPrevious,
    failNextIntentClear: () => { clearIntentFails = true },
    hasStartIntent: () => startIntent !== undefined,
    keepRemoteStateIn: (directory: string) => { remoteState = localStateCommands(directory) },
    predecessorExitsFailingWhenStopped: () => { stoppedExit = "failure" },
    predecessorAlreadyFailed: () => { service = "failed" },
    serviceState: () => service,
    candidateBecomesReady: () => { candidateHealth = "ready" },
    healthTimesOut: () => { healthExit = 28 },
    daemonReservedMemory: () => { dropIns = [...ownReservationBodies.keys()].join(" ") },
  }
}

test("a predecessor that exits 1 while systemd stops it does not wedge the upgrade", async () => {
  const fixture = persistentUpgradeFixture("ready")
  fixture.predecessorExitsFailingWhenStopped()

  await expect(fixture.provisioner.deploy()).resolves.toBeDefined()

  expect(fixture.lifecycle).toEqual([
    "forward",
    "stop",
    "publish",
    "intent",
    "start",
    "prove",
    "clean",
    "clear-intent",
    "forward",
  ])
  expect(fixture.serviceState()).toBe("candidate")
})

test("a unit left failed by the previous daemon's exit 1 is a stopped unit: the next deploy starts and upgrades it", async () => {
  const fixture = persistentUpgradeFixture("ready")
  fixture.predecessorAlreadyFailed()

  await expect(fixture.provisioner.deploy()).resolves.toBeDefined()

  expect(fixture.lifecycle).toContain("publish")
  expect(fixture.lifecycle.filter((step) => step === "start").length).toBeGreaterThanOrEqual(1)
  expect(fixture.serviceState()).toBe("candidate")
})

test("persistent authority upgrades an older exact service before forwarding its socket", async () => {
  const { fake, lifecycle, provisioner } = persistentUpgradeFixture("ready")

  await expect(provisioner.deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
  })
  expect(lifecycle).toEqual([
    "forward",
    "stop",
    "publish",
    "intent",
    "start",
    "prove",
    "clean",
    "clear-intent",
    "forward",
  ])
  expect(
    fake.calls
      .filter((call) => call.stdin instanceof Uint8Array)
      .map((call) => call.stdin),
  ).toEqual([defaultRuntimeArchive, defaultDaemonBundle])
  expect(
    fake.calls.some((call) =>
      ["tend-start", "tend-retire"].includes(call.argv[3] ?? ""),
    ),
  ).toBe(false)
  expect(fake.forwards).toEqual([
    ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
  ])
})

test("an orphaned predecessor record is cleared after its generation is cleaned, and recovery leaves orphans to that pass", async () => {
  const { fake, provisioner } = persistentUpgradeFixture("ready")
  await provisioner.deploy()
  const commandAt = (label: string) =>
    fake.calls.findIndex((call) => call.argv[3] === label)
  const orphanAts = fake.calls
    .map((call, index) => ({ index, label: call.argv[3] ?? "" }))
    .filter((call) => call.label === "tend-previous-build-orphans")
    .map((call) => call.index)
  const recoverAt = commandAt("tend-recover")
  const cleanAt = commandAt("tend-active-clean-previous")
  expect(recoverAt).toBeGreaterThanOrEqual(0)
  expect(cleanAt).toBeGreaterThan(recoverAt)
  expect(orphanAts).toHaveLength(1)
  expect(orphanAts[0]).toBeGreaterThan(cleanAt)
})

test("replacing an older remote build reports the convergence before the service stops", async () => {
  const convergences: unknown[] = []
  const { lifecycle, provisioner } = persistentUpgradeFixture("ready", false, undefined, {
    converging: (convergence) => { convergences.push({ ...convergence, stoppedYet: lifecycle.includes("stop") }) },
  })
  await provisioner.deploy()
  expect(convergences).toEqual([{ from: "0.1.7", to: "0.1.8", stoppedYet: false }])
})

test("replacing a remote of the same build with another artifact reports no convergence", async () => {
  const convergences: unknown[] = []
  const { lifecycle, provisioner } = persistentUpgradeFixture("ready", false, { standing: "0.1.8", selected: "0.1.8" }, {
    converging: (convergence) => { convergences.push(convergence) },
  })
  await provisioner.deploy()
  expect(lifecycle).toContain("stop")
  expect(convergences).toEqual([])
})

test("an active remote turn postpones only that machine's service replacement", async () => {
  const { lifecycle, provisioner } = persistentUpgradeFixture("ready", false, undefined, {
    openUpdateHold: async () => { throw new Error("An active conversation has not settled; the update was postponed.") },
  })
  await expect(provisioner.deploy()).rejects.toThrow(/active conversation has not settled/)
  expect(lifecycle).not.toContain("stop")
  expect(lifecycle).not.toContain("publish")
})

test("a remote is force-held on its own socket before exact stop, then released", async () => {
  const events: string[] = []
  const { lifecycle, provisioner } = persistentUpgradeFixture("ready", false, undefined, {
    openUpdateHold: async (socket) => {
      expect(socket).toBe("/tmp/tend-ssh-501/remote.sock")
      events.push("prepare")
      return {
        alive: () => true,
        commit: async () => { throw new Error("A remote force hold must not be committed.") },
        close: async () => { events.push("release"); expect(lifecycle).toContain("stop") },
      }
    },
  })
  await provisioner.deploy()
  expect(events).toEqual(["prepare", "release"])
  expect(lifecycle.slice(0, 2)).toEqual(["forward", "stop"])
})

test("a lost remote force hold refuses before service stop and is released", async () => {
  for (const cause of ["lost"] as const) {
    let released = 0
    const { lifecycle, provisioner } = persistentUpgradeFixture("ready", false, undefined, {
      openUpdateHold: async () => ({
        alive: () => cause !== "lost",
        commit: async () => { throw new Error("A remote force hold must not be committed.") },
        close: async () => { released += 1 },
      }),
    })
    await expect(provisioner.deploy()).rejects.toThrow()
    expect(lifecycle).not.toContain("stop")
    expect(released).toBe(1)
  }
})

test("a refused persistent stop releases the force hold and leaves the exact old service running", async () => {
  let committed = 0
  let released = 0
  const { fake, lifecycle, provisioner } = persistentUpgradeFixture("ready", false, undefined, {
    openUpdateHold: async () => ({
      alive: () => true,
      commit: async () => { committed += 1 },
      close: async () => { released += 1 },
    }),
  })
  const run = fake.connection.runRemote
  let stopRefused = false
  let provedStandingAfterRefusal = false
  fake.connection.runRemote = (argv, options) => {
    const command = transactionCommandArgv(argv)
    if (command.includes("systemctl") && command.includes("stop")) {
      stopRefused = true
      return Promise.resolve(result(1))
    }
    if (stopRefused && command.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) {
      provedStandingAfterRefusal = true
    }
    return run(argv, options)
  }
  await expect(provisioner.deploy()).rejects.toThrow()
  expect(committed).toBe(0)
  expect(released).toBe(1)
  expect(provedStandingAfterRefusal).toBe(true)
  expect(lifecycle).not.toContain("stop")
  expect(lifecycle).not.toContain("publish")
})

test("persistent health timeout after candidate state write keeps candidate and predecessor", async () => {
  const log = recordingLog()
  const { fake, lifecycle, provisioner, candidateWroteState, predecessorRetained } = persistentUpgradeFixture("failed", false, undefined, { log })

  const failure = await provisioner.deploy().then(
    () => { throw new Error("deploy must fail") },
    (error: unknown) => error,
  )
  expect(failure).toBeInstanceOf(RemoteDaemonNotReady)
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect((failure as Error).message).toContain(
    'The machine "brian@dev.internal" is unreachable. The persistent service did not become ready within 120 s.',
  )
  expect(
    log.lines.some((line) => line.level === "error" && line.message.includes("did not become ready within 120 s")),
  ).toBe(true)
  expect(lifecycle).toEqual([
    "forward",
    "stop",
    "publish",
    "intent",
    "start",
  ])
  expect(candidateWroteState()).toBe(true)
  expect(predecessorRetained()).toBe(true)
  expect(
    fake.calls.some((call) => call.argv[3] === "tend-active-clean-previous"),
  ).toBe(false)
  expect(fake.forwards).toHaveLength(1)

  const retryAt = fake.calls.length
  await expect(provisioner.deploy()).rejects.toThrow()
  expect(
    fake.calls.slice(retryAt).some((call) =>
      ["tend-active-restore", "tend-active-clean-previous", "tend-active-start-intent-clear"].includes(call.argv[3] ?? "") ||
      (call.argv.includes("systemctl") && call.argv.includes("stop")),
    ),
  ).toBe(false)
  expect(predecessorRetained()).toBe(true)
})

test("a deploy whose readiness wait expired adopts the service once it is ready, with no second deploy", async () => {
  const fixture = persistentUpgradeFixture("failed")
  await expect(fixture.provisioner.deploy()).rejects.toBeInstanceOf(RemoteDaemonNotReady)
  const startedBefore = fixture.lifecycle.filter((step) => step === "start").length
  const publishedBefore = fixture.lifecycle.filter((step) => step === "publish").length

  fixture.candidateBecomesReady()
  fixture.daemonReservedMemory()

  await expect(fixture.provisioner.deploy()).resolves.toBeDefined()
  expect(fixture.lifecycle.filter((step) => step === "start")).toHaveLength(startedBefore)
  expect(fixture.lifecycle.filter((step) => step === "publish")).toHaveLength(publishedBefore)
  expect(fixture.lifecycle).not.toContain("restore")
  expect(fixture.serviceState()).toBe("candidate")
})

test("the readiness failure names what it probed and the last answer it got", async () => {
  const log = recordingLog()
  const { provisioner } = persistentUpgradeFixture("failed", false, undefined, { log })

  const failure = await provisioner.deploy().then(() => undefined, (error: unknown) => error as Error)

  expect(failure?.message).toContain("Probed the systemd unit, its process and active generation, and /v1/health.")
  expect(failure?.message).toContain("Last answer: /v1/health exited 7")
  expect(log.lines.some((line) => line.level === "error" && String(line.detail ?? "").includes("Last answer: /v1/health exited 7"))).toBe(true)
})

test("a daemon that is up but too busy to answer health gets the longer wait, and is adopted", async () => {
  const clock = testClock({ startsAt: 0 })
  const fixture = persistentUpgradeFixture("failed", false, undefined, {
    now: clock.now,
    sleep: async (milliseconds: number) => {
      await clock.advance(milliseconds)
      if (clock.now() > 200_000) fixture.candidateBecomesReady()
    },
  })
  fixture.healthTimesOut()

  await expect(fixture.provisioner.deploy()).resolves.toBeDefined()
  expect(fixture.serviceState()).toBe("candidate")
})

test("a daemon busy past the longer wait fails naming its timed-out health answer and the longer bound", async () => {
  const clock = testClock({ startsAt: 0 })
  const fixture = persistentUpgradeFixture("failed", false, undefined, { now: clock.now, sleep: clock.advance })
  fixture.healthTimesOut()

  const failure = await fixture.provisioner.deploy().then(() => undefined, (error: unknown) => error as Error)

  expect(failure?.message).toContain("did not become ready within 300 s")
  expect(failure?.message).toContain("/v1/health exited 28")
})

test("a service down for good still fails at the ordinary readiness bound", async () => {
  const { provisioner } = persistentUpgradeFixture("failed")
  const failure = await provisioner.deploy().then(() => undefined, (error: unknown) => error as Error)
  expect(failure?.message).toContain("did not become ready within 120 s")
})

test("a daemon that reserved its own memory is proven and adopted, not refused forever", async () => {
  const fixture = persistentUpgradeFixture("ready")
  fixture.daemonReservedMemory()

  await expect(fixture.provisioner.deploy()).resolves.toBeDefined()

  expect(fixture.serviceState()).toBe("candidate")
})

test("cancelling a hung deploy ends it as unavailable, and the next deploy is a new attempt", async () => {
  const fixture = persistentUpgradeFixture("ready")
  const connection = fixture.fake.connection as { forward: typeof fixture.fake.connection.forward }
  const forward = connection.forward
  let reached: () => void = () => {}
  const hung = new Promise<void>((resolve) => { reached = resolve })
  connection.forward = () => {
    reached()
    return new Promise<never>(() => {})
  }
  const first = fixture.provisioner.deploy()
  await hung

  fixture.provisioner.cancelDeploy()
  connection.forward = forward

  await expect(first).rejects.toBeInstanceOf(MachineUnavailable)
  const second = fixture.provisioner.deploy()
  expect(second).not.toBe(first)
  await expect(second).resolves.toBeDefined()
})

test("a deploy asked for while a cancelled one winds down is a new attempt once it has ended", async () => {
  const fixture = persistentUpgradeFixture("ready")
  const connection = fixture.fake.connection as { forward: typeof fixture.fake.connection.forward }
  const forward = connection.forward
  let reached: () => void = () => {}
  const hung = new Promise<void>((resolve) => { reached = resolve })
  connection.forward = () => {
    reached()
    return new Promise<never>(() => {})
  }
  const first = fixture.provisioner.deploy()
  await hung

  fixture.provisioner.cancelDeploy()
  connection.forward = forward
  const second = fixture.provisioner.deploy()

  await expect(first).rejects.toBeInstanceOf(MachineUnavailable)
  await expect(second).resolves.toBeDefined()
})

test("a failed candidate never restores a predecessor below the cutover floor", async () => {
  const { lifecycle, provisioner } = persistentUpgradeFixture(
    "failed",
    false,
    { standing: "0.1.7", selected: "0.1.8" },
    { cutoverFloor: "0.1.8" },
  )

  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(lifecycle).not.toContain("restore")
})

test("exact candidate health clears an intent left after predecessor cleanup", async () => {
  const { fake, provisioner, failNextIntentClear, hasStartIntent, predecessorRetained } =
    persistentUpgradeFixture("ready", false, undefined, { log: silentLog })
  failNextIntentClear()

  await expect(provisioner.deploy()).resolves.toBeDefined()
  expect(predecessorRetained()).toBe(false)
  expect(hasStartIntent()).toBe(true)

  const retryAt = fake.calls.length
  await expect(provisioner.deploy()).resolves.toBeDefined()
  expect(hasStartIntent()).toBe(false)
  expect(
    fake.calls.slice(retryAt).some((call) => call.argv[3] === "tend-active-start-intent-clear"),
  ).toBe(true)
  expect(
    fake.calls.slice(retryAt).some((call) => call.argv[3] === "tend-active-restore"),
  ).toBe(false)
})

test("a higher standing version is adopted, not replaced, until the downgrade is chosen", async () => {
  const log = recordingLog()
  let consumed = 0
  const { fake, lifecycle, provisioner } = persistentUpgradeFixture(
    "ready",
    false,
    { standing: "0.1.96", selected: "0.0.1-alpha.1" },
    {
      log,
      downgradeChoice: {
        path: "/home/brian/.config/tend/state/machines/brian@dev.internal/downgrade",
        read: async () => undefined,
        consume: async () => { consumed += 1 },
        noteRemoteBuild: async () => {},
      },
    },
  )

  await expect(provisioner.deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
    skew: {
      remoteBuildId: "0.1.96",
      localBuildId: "0.0.1-alpha.1",
      choicePath: "/home/brian/.config/tend/state/machines/brian@dev.internal/downgrade",
    },
  })
  expect(consumed).toBe(0)
  expect(lifecycle).toEqual(["forward"])
  expect(fake.calls.filter((call) => call.stdin instanceof Uint8Array)).toEqual([])
  expect(log.lines).toEqual([
    {
      level: "warn",
      message:
        "dev-brian runs Tend 0.1.96; this Tend is 0.0.1-alpha.1 and did not downgrade it. Upgrade this Tend, or write 0.1.96 to /home/brian/.config/tend/state/machines/brian@dev.internal/downgrade to choose the downgrade.",
      detail: undefined,
    },
    { level: "info", message: "Deployed the Tend daemon to dev-brian in 0 ms.", detail: undefined },
  ])
})

test("a downgrade below the cutover floor is refused and the newer remote is kept", async () => {
  const log = recordingLog()
  let consumed = 0
  const { fake, lifecycle, provisioner } = persistentUpgradeFixture(
    "ready",
    false,
    { standing: "0.0.1-alpha.94", selected: "0.0.1-alpha.92" },
    {
      log,
      cutoverFloor: "0.0.1-alpha.93",
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.0.1-alpha.94",
        consume: async () => { consumed += 1 },
        noteRemoteBuild: async () => {},
      },
    },
  )

  await expect(provisioner.deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
    skew: {
      remoteBuildId: "0.0.1-alpha.94",
      localBuildId: "0.0.1-alpha.92",
      choicePath: "/choice",
    },
  })
  expect(consumed).toBe(0)
  expect(lifecycle).toEqual(["forward"])
  expect(fake.calls.filter((call) => call.stdin instanceof Uint8Array)).toEqual([])
  expect(fake.calls.some((call) => call.argv[3] === "tend-state-before-restore")).toBe(false)
  expect(log.lines).toEqual([
    {
      level: "warn",
      message:
        "dev-brian keeps Tend 0.0.1-alpha.94: Tend 0.0.1-alpha.92 predates 0.0.1-alpha.93, which moved phones to the new relay.",
      detail: undefined,
    },
    { level: "info", message: "Deployed the Tend daemon to dev-brian in 0 ms.", detail: undefined },
  ])
})

test("a downgrade choice naming another build does not downgrade, and is left standing", async () => {
  let consumed = 0
  const { lifecycle, provisioner } = persistentUpgradeFixture(
    "ready",
    false,
    { standing: "0.1.96", selected: "0.0.1-alpha.1" },
    {
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.1.95",
        consume: async () => { consumed += 1 },
        noteRemoteBuild: async () => {},
      },
    },
  )

  await expect(provisioner.deploy()).resolves.toMatchObject({
    skew: { remoteBuildId: "0.1.96", localBuildId: "0.0.1-alpha.1", choicePath: "/choice" },
  })
  expect(lifecycle).toEqual(["forward"])
  expect(consumed).toBe(0)
})

test("a downgrade choice that cannot be spent is no choice: the newer remote is kept", async () => {
  const log = recordingLog()
  const { lifecycle, provisioner } = persistentUpgradeFixture(
    "ready",
    false,
    { standing: "0.1.96", selected: "0.0.1-alpha.1" },
    {
      log,
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.1.96",
        consume: async () => { throw new Error("EACCES: permission denied") },
        noteRemoteBuild: async () => {},
      },
    },
  )

  await expect(provisioner.deploy()).resolves.toMatchObject({
    skew: { remoteBuildId: "0.1.96", localBuildId: "0.0.1-alpha.1", choicePath: "/choice" },
  })
  expect(lifecycle).toEqual(["forward"])
  expect(log.lines.map((line) => line.message)).toEqual([
    "The downgrade choice at /choice could not be consumed; dev-brian keeps Tend 0.1.96.",
    "dev-brian runs Tend 0.1.96; this Tend is 0.0.1-alpha.1 and did not downgrade it. Upgrade this Tend, or write 0.1.96 to /choice to choose the downgrade.",
    "Deployed the Tend daemon to dev-brian in 0 ms.",
  ])
})

test.each(["ready", "failed"] as const)(
  "the chosen downgrade replaces a higher version with %s candidate health",
  async (candidateHealth) => {
    const log = recordingLog()
    const consumedBefore: string[] = []
    const { fake, lifecycle, provisioner } = persistentUpgradeFixture(
      candidateHealth,
      false,
      { standing: "0.1.96", selected: "0.0.1-alpha.1" },
      {
        log,
        downgradeChoice: {
          path: "/choice",
          read: async () => "0.1.96",
          consume: async () => { consumedBefore.push(...lifecycle) },
          noteRemoteBuild: async () => {},
        },
      },
    )

    if (candidateHealth === "ready") {
      await expect(provisioner.deploy()).resolves.toEqual({
        machineId: "brian@dev.internal",
        socketPath: "/tmp/tend-ssh-501/remote.sock",
      })
      expect(lifecycle).toEqual([
        "inspect-state", "forward", "stop", "publish", "intent", "start", "prove", "clean", "clear-intent", "forward",
      ])
      expect(fake.forwards).toHaveLength(2)
    } else {
      await expect(provisioner.deploy()).rejects.toBeInstanceOf(
        RemoteDaemonNotReady,
      )
      expect(lifecycle).toEqual([
        "inspect-state", "forward", "stop", "publish", "intent", "start",
      ])
      expect(fake.forwards).toHaveLength(1)
    }
    expect(
      fake.calls
        .filter((call) => call.stdin instanceof Uint8Array)
        .map((call) => call.stdin),
    ).toEqual([defaultRuntimeArchive, defaultDaemonBundle])
    expect(log.lines[0]).toEqual({
      level: "warn",
      message:
        "Downgrading dev-brian from Tend 0.1.96 to 0.0.1-alpha.1, as chosen in /choice.",
      detail: undefined,
    })
    expect(consumedBefore).toEqual([])
  },
)

test("a chosen persistent downgrade restores the kept state document between stopping the newer service and publishing the old", async () => {
  const pre = stateWrittenBy("0.0.1-alpha.1", 40)
  const newer = stateWrittenBy("0.1.96", 44)
  const stateDirectory = await remoteStateDirectory({
    [STATE_DOCUMENT]: newer,
    [`${STATE_DOCUMENT}.before-0.0.1-alpha.1`]: pre,
  })
  const { fake, lifecycle, provisioner, keepRemoteStateIn } = persistentUpgradeFixture(
    "ready",
    false,
    { standing: "0.1.96", selected: "0.0.1-alpha.1" },
    {
      log: silentLog,
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.1.96",
        consume: async () => {},
        noteRemoteBuild: async () => {},
      },
    },
  )
  keepRemoteStateIn(stateDirectory)

  await expect(provisioner.deploy()).resolves.toBeDefined()

  expect(lifecycle).toEqual([
    "inspect-state", "forward", "stop", "restore-state", "publish", "intent", "start", "prove", "clean", "clear-intent", "forward",
  ])
  expect(fake.calls.find((call) => call.argv[3] === "tend-state-before-inspect")?.argv[4]).toBe(
    "/home/brian/.local/share/dev.michiadas.tend/state",
  )
  expect(await filesIn(stateDirectory)).toEqual({
    [STATE_DOCUMENT]: pre,
    [`${STATE_DOCUMENT}.rolled-back-0.1.96`]: newer,
  })
})

test("a healthy older active commits retained custody before upgrading to the desired build", async () => {
  const { lifecycle, provisioner } = persistentUpgradeFixture("ready", true)

  await expect(provisioner.deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
  })
  expect(lifecycle).toEqual([
    "clean",
    "forward",
    "stop",
    "publish",
    "intent",
    "start",
    "prove",
    "clean",
    "clear-intent",
    "forward",
  ])
})

const interruptedPersistentUpgradeFixture = (
  boundary:
    | "move"
    | "promote"
    | "intent"
    | "start"
    | "start-backoff"
    | "start-failed"
    | "publish"
    | "none",
  installedRung: UnitRungName,
  standingBuild: string,
) => {
  const oldDaemonBundle = new TextEncoder().encode("older daemon bundle")
  const oldDescriptor = describeLinuxArtifact({
    runtime: defaultRuntime,
    runtimeArchive: defaultRuntimeArchive,
    daemonBundle: oldDaemonBundle,
  })
  const oldGeneration = deriveArtifactGeneration(
    oldDescriptor.runtime.sha256,
    oldDescriptor.daemonBundle.sha256,
  )
  const newerDaemonBundle = new TextEncoder().encode("newer daemon bundle")
  const newerDescriptor = describeLinuxArtifact({
    runtime: defaultRuntime,
    runtimeArchive: defaultRuntimeArchive,
    daemonBundle: newerDaemonBundle,
  })
  const newerGeneration = deriveArtifactGeneration(
    newerDescriptor.runtime.sha256,
    newerDescriptor.daemonBundle.sha256,
  )
  let active: "old" | "candidate" | "newer" | "missing" = "old"
  let staged: "candidate" | "newer" = "candidate"
  let previousDescriptor = oldDescriptor
  let previous = false
  let incoming = false
  let startIntent: string | undefined
  let previousPath = "/tmp/tend-daemon-1000/active.previous-0123456789abcdef"
  let service: "old" | "candidate" | "newer" | "stopped" | "backoff" | "failed" = "old"
  let crashArmed = true
  let offline = false
  let exactUnit = true
  let cutoverFloor = "0.1.0"
  let previousBuildAnswer = "previous-build 0.1.7\n"
  let lonePreviousAnswer = "no-previous\n"
  let unit = installedRung
  let launchedBy = installedRung
  const events: string[] = []
  const descriptor = () =>
    active === "newer" ? newerDescriptor : active === "candidate" ? defaultDescriptor : oldDescriptor
  const activeIdentity = (current: typeof oldDescriptor) =>
    `active-generation-v1\n` +
    `runtime ${current.runtime.sha256} ${current.runtime.bytes}\n` +
    `daemon ${current.daemonBundle.sha256} ${current.daemonBundle.bytes}\n`
  const serviceProof = () =>
    [
      "UnitFileState=enabled",
      "LoadState=loaded",
      "FragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
      "DropInPaths=",
      "NeedDaemonReload=no",
      ...(service === "stopped"
        ? ["ActiveState=inactive", "SubState=dead", "MainPID=0"]
        : service === "backoff"
          ? [
              "ActiveState=activating",
              "SubState=auto-restart",
              "MainPID=0",
            ]
          : service === "failed"
            ? ["ActiveState=failed", "SubState=failed", "MainPID=0"]
        : [
            "ActiveState=active",
            "SubState=running",
            `MainPID=${service === "newer" ? "4444" : service === "candidate" ? "4343" : "4242"}`,
          ]),
    ]
      .map((line) => `${line}\n`)
      .join("")
  const custodyWire = () => {
    if (active === "missing") return ""
    const current = descriptor()
    return (
      `persistent-active-custody-v1\n` +
      `active-runtime ${current.runtime.sha256} ${current.runtime.bytes}\n` +
      `active-daemon ${current.daemonBundle.sha256} ${current.daemonBundle.bytes}\n` +
      `start-intent ${startIntent ?? "none"}\n` +
      (previous
        ? `previous ${previousPath.slice(previousPath.lastIndexOf("/") + 1)}\n` +
          `previous-runtime ${previousDescriptor.runtime.sha256} ${previousDescriptor.runtime.bytes}\n` +
          `previous-daemon ${previousDescriptor.daemonBundle.sha256} ${previousDescriptor.daemonBundle.bytes}\n`
        : "previous none\n")
    )
  }
  const crashAfter = (current: typeof boundary) => {
    if (!crashArmed || boundary !== current) return
    crashArmed = false
    offline = true
    throw new Error(`connection lost after ${current}`)
  }
  const fake = fakeConnection(
    (argv) => {
      if (offline) throw new Error("ssh transport is offline")
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (
        argv[3] === "tend-user-service-runtime" ||
        argv[3] === "tend-user-service-retired-fence" ||
        argv.includes("show-environment")
      ) return result(0)
      if (argv[3] === "tend-user-service-unit-proof") {
        return result(0, exactUnit ? installedUnitAnswer(unit) : `${"e".repeat(64)} 100\n`)
      }
      if (argv[0] === "loginctl") return result(0, "yes\n")
      if (
        argv.includes(
          "--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID",
        )
      ) return result(0, serviceProof())
      if (argv[3] === "tend-daemon-process-receipt") {
        const launchedByStandingArgv = argv.includes(`--${unitRungNamed(launchedBy).launch}`)
        return service === "stopped" || service === "backoff" || service === "failed" || service !== active || !launchedByStandingArgv
          ? result(1)
          : result(0)
      }
      if (argv[3] === "tend-active-generation-proof") {
        return active === "missing" ? result(1) : result(0, activeIdentity(descriptor()))
      }
      if (argv[3] === "tend-persistent-active-custody") {
        return active === "missing" ? result(1) : result(0, custodyWire())
      }
      if (argv[0] === "curl") {
        if (service === "stopped" || service === "backoff" || service === "failed") return result(7)
        events.push(`prove:${service}`)
        return result(
          0,
          health(
            service === "newer" ? "0.0.1-alpha.61" : service === "candidate" ? "0.0.1-alpha.60" : standingBuild,
            service === "newer" ? newerGeneration : service === "candidate" ? defaultGeneration : oldGeneration,
          ),
        )
      }
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-active-prepare") {
        incoming = true
        staged = argv[5]?.includes("/daemon-0.0.1-alpha.61-") ? "newer" : "candidate"
        return result(0)
      }
      if (argv[3] === "tend-active-move-previous") {
        previousDescriptor = descriptor()
        active = "missing"
        previous = true
        previousPath = argv[5]!
        events.push("move")
        crashAfter("move")
        return result(0)
      }
      if (argv[3] === "tend-active-promote") {
        active = staged
        incoming = false
        events.push("promote")
        crashAfter("promote")
        return result(0)
      }
      if (argv[3] === "tend-active-start-intent-mark") {
        startIntent = argv[7]!
        events.push("intent")
        crashAfter("intent")
        return result(0, "start-intent-v1\n")
      }
      if (argv[3] === "tend-active-start-intent-clear") {
        startIntent = undefined
        events.push("clear-intent")
        return result(0, "start-intent-cleared-v1\n")
      }
      if (argv[3] === "tend-previous-build-write") return result(0, "previous-build-written-v1\n")
      if (argv[3] === "tend-previous-build-read") return result(0, previousBuildAnswer)
      if (argv[3] === "tend-previous-build-clear") return result(0, "previous-build-cleared-v1\n")
      if (argv[3] === "tend-active-clean-previous") {
        previous = false
        events.push("clean")
        return result(0)
      }
      if (argv[3] === "tend-user-service-install") {
        const published = rungOfUnitDigest(argv[8])
        if (published === undefined || argv[11] !== remoteUserServiceUnitIdentity(devboxUnit(unit)).digest) {
          return result(1)
        }
        unit = published
        events.push(`unit:${published}`)
        crashAfter("publish")
        return result(0)
      }
      if (argv[3] === "tend-active-restore") {
        active = "old"
        previous = false
        incoming = false
        events.push("restore")
        return result(0, "restored-v1\n")
      }
      if (argv.includes("systemctl") && argv.includes("stop")) {
        service = service === "failed" ? "failed" : "stopped"
        events.push("stop")
        return result(0)
      }
      if (argv.includes("systemctl") && argv.includes("start")) {
        if (active === "missing") return result(1)
        service = active
        launchedBy = unit
        events.push(`start:${service}`)
        if (
          (boundary === "start-backoff" || boundary === "start-failed") &&
          crashArmed
        ) {
          service = boundary === "start-backoff" ? "backoff" : "failed"
          crashAfter(boundary)
        } else {
          crashAfter("start")
        }
        return result(0)
      }
      if (argv[3] === "tend-start" || argv[3] === "tend-retire") {
        throw new Error("persistent authority must stay owned by systemd")
      }
      return result(0)
    },
    result(0),
    () => result(0),
    () => {
      events.push("forward")
    },
    "persistent",
    () => {
      events.push("recover")
      if (active === "missing" && previous) {
        active = "old"
        previous = false
      }
      incoming = false
      return result(0, active === "missing" ? "missing\n" : "valid\n")
    },
    () => result(previous || incoming ? 2 : 0),
    () => result(0, lonePreviousAnswer),
  )
  const log = recordingLog()
  const createProvisioner = (buildId: "0.0.1-alpha.60" | "0.0.1-alpha.61" = "0.0.1-alpha.60") =>
    createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => defaultRuntime),
      buildId,
      cutoverFloor,
      log,
      readArtifactDescriptor: async () => buildId === "0.0.1-alpha.61" ? newerDescriptor : defaultDescriptor,
      readRuntimeArchive: async () => defaultRuntimeArchive,
      readDaemonBundle: async () => buildId === "0.0.1-alpha.61" ? newerDaemonBundle : defaultDaemonBundle,
      openUpdateHold: async () => ({
        alive: () => true,
        commit: async () => {},
        close: async () => {},
      }),
    })
  return {
    createProvisioner,
    events,
    log,
    resumeConnection: () => {
      offline = false
    },
    replaceUnit: () => {
      exactUnit = false
    },
    replaceActive: () => {
      active = "old"
    },
    moveUnitTo: (rung: UnitRungName) => {
      unit = rung
    },
    setCutoverFloor: (value: string) => {
      cutoverFloor = value
    },
    setLonePreviousAnswer: (value: string) => {
      lonePreviousAnswer = value
    },
    setPreviousBuildAnswer: (value: string) => {
      previousBuildAnswer = value
    },
    state: () => ({ active, previous, incoming, service, startIntent: startIntent !== undefined }),
    unit: () => ({ installed: unit, launchedBy }),
    fake,
  }
}

const unitInstalls = (fixture: ReturnType<typeof interruptedPersistentUpgradeFixture>) =>
  fixture.fake.calls.filter((call) => call.argv[3] === "tend-user-service-install")

test("a deploy moves the older unit a devbox holds to current between its stop and its start", async () => {
  const fixture = interruptedPersistentUpgradeFixture("none", "before-station-rename-v1", "0.0.1-alpha.59")

  await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()

  expect(fixture.state()).toMatchObject({ active: "candidate", service: "candidate", previous: false, startIntent: false })
  expect(fixture.unit()).toEqual({ installed: "current", launchedBy: "current" })
  const upgrade = fixture.events.filter((event) => event !== "forward" && !event.startsWith("prove:"))
  expect(upgrade).toEqual(["recover", "stop", "move", "promote", "intent", "unit:current", "start:candidate", "clean", "clear-intent"])
  const [install] = unitInstalls(fixture)
  expect(install?.argv[11]).toBe(remoteUserServiceUnitIdentity(devboxUnit("before-station-rename-v1")).digest)
  expect(install?.argv).toEqual(expect.arrayContaining(["systemctl", "daemon-reload"]))
  expect(install?.stdin).toBe(devboxUnit("current").service.unitText)
  const intent = fixture.fake.calls.find((call) => call.argv[3] === "tend-active-start-intent-mark")?.argv[7]
  expect(intent?.split(" ").slice(0, 1)).toEqual(["v2"])
  expect(intent?.split(" ").slice(-2)).toEqual([
    remoteUserServiceUnitIdentity(devboxUnit("before-station-rename-v1")).digest,
    remoteUserServiceUnitIdentity(devboxUnit("current")).digest,
  ])
  expect(fixture.log.lines).toEqual([{ level: "info", message: "Deployed the Tend daemon to dev-brian in 0 ms.", detail: undefined }])
})

test.each(["intent", "publish"] as const)(
  "a deploy cut off after the unit move's %s finishes the move and the start",
  async (boundary) => {
    const fixture = interruptedPersistentUpgradeFixture(boundary, "before-station-rename-v1", "0.0.1-alpha.59")
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    expect(fixture.state()).toMatchObject({ service: "stopped", startIntent: true, previous: true })
    expect(fixture.unit().installed).toBe(boundary === "publish" ? "current" : "before-station-rename-v1")

    fixture.resumeConnection()
    const resumeAt = fixture.events.length
    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()

    expect(fixture.state()).toEqual({
      active: "candidate",
      previous: false,
      incoming: false,
      service: "candidate",
      startIntent: false,
    })
    expect(fixture.unit()).toEqual({ installed: "current", launchedBy: "current" })
    const resumed = fixture.events.slice(resumeAt)
    expect(resumed.filter((event) => event.startsWith("unit:"))).toEqual(boundary === "intent" ? ["unit:current"] : [])
    expect(resumed).not.toContain("restore")
    expect(resumed).not.toContain("start:old")
    expect(unitInstalls(fixture)).toHaveLength(1)
  },
)

test("a deploy cut off after the unit move refuses a unit that is neither side of it", async () => {
  const fixture = interruptedPersistentUpgradeFixture("intent", "before-station-rename-v1", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  fixture.moveUnitTo("before-oom-containment-v1")
  const resumeAt = fixture.events.length

  await expect(fixture.createProvisioner().deploy()).rejects.toBeInstanceOf(MachineUnavailable)

  expect(fixture.events.slice(resumeAt).filter((event) => event.startsWith("start:") || event.startsWith("unit:"))).toEqual([])
  expect(fixture.unit().installed).toBe("before-oom-containment-v1")
  expect(fixture.state()).toMatchObject({ startIntent: true, service: "stopped" })
})

test("recovery never restores a lone predecessor below the cutover floor", async () => {
  for (const [cutoverFloor, expected] of [
    ["0.1.8", "skip"],
    ["0.1.0", "restore"],
  ] as const) {
    const fixture = interruptedPersistentUpgradeFixture(
      "move",
      "before-station-rename-v1",
      "0.0.1-alpha.59",
    )
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    const moved = fixture.fake.calls.find(
      (call) => call.argv[3] === "tend-active-move-previous",
    )
    const movedTo = moved?.argv[5]
    if (movedTo === undefined) throw new Error("the interrupted deploy did not move the active generation")
    const name = movedTo.slice(movedTo.lastIndexOf("/") + 1)
    fixture.setCutoverFloor(cutoverFloor)
    fixture.setLonePreviousAnswer(`lone-previous ${name} 0.1.7\n`)
    fixture.resumeConnection()
    const resumeAt = fixture.fake.calls.length

    await fixture.createProvisioner().deploy().catch(() => undefined)

    const recover = fixture.fake.calls
      .slice(resumeAt)
      .find((call) => call.argv[3] === "tend-recover")
    expect(recover?.argv.at(-1)).toBe(
      expected === "skip" ? "skip" : `restore:${name}:0.1.7`,
    )
  }
})

test.each(["0.0.1-alpha.58", "not-a-version"])(
  "a predecessor below the current unit's launch floor (%s) keeps the older unit, says why, and still upgrades",
  async (standingBuild) => {
    const fixture = interruptedPersistentUpgradeFixture("none", "before-station-rename-v1", standingBuild)

    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()

    expect(fixture.state()).toMatchObject({ active: "candidate", service: "candidate", previous: false })
    expect(fixture.unit()).toEqual({ installed: "before-station-rename-v1", launchedBy: "before-station-rename-v1" })
    expect(unitInstalls(fixture)).toEqual([])
    const receipts = fixture.fake.calls.filter((call) => call.argv[3] === "tend-daemon-process-receipt")
    expect(receipts.length).toBeGreaterThan(0)
    for (const receipt of receipts) {
      expect(receipt.argv).toContain("--contexts-directory")
    }
    const intent = fixture.fake.calls.find((call) => call.argv[3] === "tend-active-start-intent-mark")?.argv[7]
    expect(intent?.startsWith("v1 ")).toBe(true)
    expect(fixture.log.lines).toEqual([
      {
        level: "warn",
        message:
          `dev-brian keeps its before-station-rename-v1 unit: Tend ${standingBuild}, the build it rolls back to, is older than 0.0.1-alpha.59, the oldest build that accepts the current unit's launch.`,
        detail: undefined,
      },
      { level: "info", message: "Deployed the Tend daemon to dev-brian in 0 ms.", detail: undefined },
    ])
  },
)

test("a deploy that needs no restart never rewrites the older unit a devbox holds", async () => {
  const fixture = interruptedPersistentUpgradeFixture("none", "before-station-rename-v1", "0.0.1-alpha.58")
  await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
  const upgradeCalls = fixture.fake.calls.length

  await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()

  const exactDeploy = fixture.fake.calls.slice(upgradeCalls)
  expect(exactDeploy.some((call) => call.argv[3] === "tend-user-service-install")).toBe(false)
  expect(exactDeploy.some((call) => call.argv.includes("stop"))).toBe(false)
  expect(fixture.unit()).toEqual({ installed: "before-station-rename-v1", launchedBy: "before-station-rename-v1" })
})

test.each([
  "move",
  "promote",
  "intent",
  "start",
] as const)(
  "a fresh deploy resumes persistent upgrade after losing the client following %s",
  async (boundary) => {
    const fixture = interruptedPersistentUpgradeFixture(boundary, "current", "0.0.1-alpha.59")
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    const interrupted = fixture.state()
    expect(interrupted.service).toBe(
      boundary === "start"
        ? "candidate"
        : "stopped",
    )
    expect(interrupted.previous).toBe(true)

    fixture.resumeConnection()
    const secondRunAt = fixture.events.length
    await expect(fixture.createProvisioner().deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })

    expect(fixture.state()).toEqual({
      active: "candidate",
      previous: false,
      incoming: false,
      service: "candidate",
      startIntent: false,
    })
    expect(fixture.events.slice(secondRunAt).at(-1)).toBe("forward")
    expect(
      fixture.fake.calls.some((call) =>
        ["tend-start", "tend-retire"].includes(call.argv[3] ?? ""),
      ),
    ).toBe(false)
  },
)

test("a crash between promotion and intent still restores a predecessor at or above the floor", async () => {
  const fixture = interruptedPersistentUpgradeFixture("promote", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  const resumeAt = fixture.events.length

  await expect(fixture.createProvisioner().deploy()).resolves.toEqual({
    machineId: "brian@dev.internal",
    socketPath: "/tmp/tend-ssh-501/remote.sock",
  })

  expect(fixture.events.slice(resumeAt)).toContain("restore")
  expect(fixture.events.slice(resumeAt).at(-1)).toBe("forward")
  expect(fixture.fake.calls.some((call) => call.argv[3] === "tend-previous-build-clear")).toBe(true)
})

test("a predecessor recorded below the cutover floor is never restored", async () => {
  const fixture = interruptedPersistentUpgradeFixture("promote", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  fixture.setCutoverFloor("0.1.8")
  const resumeAt = fixture.events.length

  await expect(fixture.createProvisioner().deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fixture.events.slice(resumeAt)).not.toContain("restore")
})

test("a predecessor with no recorded build is never restored", async () => {
  const fixture = interruptedPersistentUpgradeFixture("promote", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  fixture.setPreviousBuildAnswer("previous-build none\n")
  const resumeAt = fixture.events.length

  await expect(fixture.createProvisioner().deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fixture.events.slice(resumeAt)).not.toContain("restore")
})

test("the forward activation records the predecessor's build before it moves the active generation", async () => {
  const { fake, provisioner } = persistentUpgradeFixture("ready")

  await expect(provisioner.deploy()).resolves.toBeDefined()

  const labels = fake.calls.map((call) => call.argv[3])
  const write = fake.calls.find((call) => call.argv[3] === "tend-previous-build-write")
  expect(write?.argv[7]).toBe("0.1.7")
  expect(labels.indexOf("tend-previous-build-write")).toBeLessThan(labels.indexOf("tend-active-move-previous"))
  expect(labels).toContain("tend-previous-build-clear")
})

test.each(["start-backoff", "start-failed"] as const)(
  "a retry after ambiguous %s restarts only the exact candidate",
  async (boundary) => {
    const fixture = interruptedPersistentUpgradeFixture(boundary, "current", "0.0.1-alpha.59")
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    fixture.resumeConnection()
    const secondRunAt = fixture.events.length

    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()

    expect(fixture.state()).toMatchObject({
      active: "candidate",
      previous: false,
      startIntent: false,
    })
    expect(fixture.events.slice(secondRunAt)).not.toContain("restore")
    expect(fixture.events.slice(secondRunAt)).toContain("start:candidate")
    expect(fixture.events.slice(secondRunAt)).toContain("clear-intent")
  },
)

test("a newer host proves the interrupted candidate before upgrading again", async () => {
  const fixture = interruptedPersistentUpgradeFixture("start-failed", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  const retryAt = fixture.events.length

  await expect(fixture.createProvisioner("0.0.1-alpha.61").deploy()).resolves.toBeDefined()

  expect(fixture.state()).toMatchObject({
    active: "newer",
    previous: false,
    service: "newer",
    startIntent: false,
  })
  const retry = fixture.events.slice(retryAt)
  expect(retry).toContain("start:candidate")
  expect(retry).toContain("start:newer")
  expect(retry.indexOf("prove:candidate")).toBeLessThan(retry.indexOf("start:newer"))
  expect(retry.indexOf("clear-intent")).toBeLessThan(retry.indexOf("start:newer"))
  expect(retry).not.toContain("restore")
})

test("a fenced retry refuses active bytes changed by another writer", async () => {
  const fixture = interruptedPersistentUpgradeFixture("start-failed", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  fixture.replaceActive()
  const secondRunAt = fixture.events.length

  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()

  expect(fixture.events.slice(secondRunAt)).not.toContain("restore")
  expect(fixture.events.slice(secondRunAt)).not.toContain("start:old")
  expect(fixture.state()).toMatchObject({ startIntent: true, previous: true })
})

test("restart-backoff recovery stays inert when the persistent unit bytes changed", async () => {
  const fixture = interruptedPersistentUpgradeFixture("start-backoff", "current", "0.0.1-alpha.59")
  await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
  fixture.resumeConnection()
  fixture.replaceUnit()
  const secondCallAt = fixture.fake.calls.length

  const refusal = await fixture.createProvisioner().deploy().then(() => undefined, (error: unknown) => error)

  expect(refusal).toBeInstanceOf(MachineUnavailable)
  expect((refusal as MachineUnavailable).machineId).toBe("brian@dev.internal")
  expect((refusal as MachineUnavailable).cause).toBeInstanceOf(RemoteUserServicePrerequisiteFailure)
  expect(((refusal as MachineUnavailable).cause as RemoteUserServicePrerequisiteFailure).check).toBe("unit")

  const secondCalls = fixture.fake.calls.slice(secondCallAt)
  expect(
    secondCalls.some(
      (call) =>
        call.argv[3] === "tend-recover" ||
        call.argv[3] === "tend-active-restore" ||
        call.argv.includes("stop") ||
        call.stdin instanceof Uint8Array,
    ),
  ).toBe(false)
})

test("conflicting authority stops before runtime or legacy mutation", async () => {
  const calls: string[][] = []
  let artifactReads = 0
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {},
    runRemote: async (argv) => {
      calls.push([...argv])
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-preflight") return result(0)
      if (argv.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (argv.includes("tend-user-home-probe")) {
        return result(0, passwdRecord)
      }
      if (argv[3] === "tend-remote-state-authority") return result(1)
      return result(1)
    },
    spawnRemote: async () => {
      throw new Error("no holder")
    },
    forward: async () => {},
    wrapAttach: (command) => command,
  }
  const provisioner = createRemoteDaemonProvisioner({
    ...options(connection, async () => {
      artifactReads += 1
      return defaultRuntime
    }),
  })

  await expect(provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(calls.some((argv) => argv.includes("tend-remote-state-authority"))).toBe(
    true,
  )
  expect(
    calls.some((argv) =>
      [
        "tend-user-service-runtime",
        "tend-user-service-retired-fence",
        "tend-gate-prepare",
        "tend-start",
      ].some((marker) => argv.includes(marker)),
    ),
  ).toBe(false)
  expect(artifactReads).toBe(0)
})

test("passwd-home mismatch refuses before authority or legacy mutation", async () => {
  const calls: string[][] = []
  let artifactReads = 0
  let spawned = 0
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {},
    runRemote: async (argv) => {
      calls.push([...argv])
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-preflight") return result(0)
      if (argv.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (argv.includes("tend-user-home-probe")) {
        return result(0, "brian:x:1001:1001:Brian:/home/other:/bin/bash\n")
      }
      return result(1)
    },
    spawnRemote: async () => {
      spawned += 1
      throw new Error("no holder")
    },
    forward: async () => {},
    wrapAttach: (command) => command,
  }
  const provisioner = createRemoteDaemonProvisioner({
    ...options(connection, async () => {
      artifactReads += 1
      return defaultRuntime
    }),
  })

  await expect(provisioner.deploy()).rejects.toThrow("does not support Tend")
  expect(
    calls.some((argv) =>
      [
        "tend-remote-state-authority",
        "tend-gate-prepare",
        "tend-start",
      ].some((marker) => argv.includes(marker)),
    ),
  ).toBe(false)
  expect({ artifactReads, spawned }).toEqual({ artifactReads: 0, spawned: 0 })
})

test("stop during authority observation remains expected cancellation", async () => {
  let authorityStarted!: () => void
  const started = new Promise<void>((resolve) => {
    authorityStarted = resolve
  })
  let artifactReads = 0
  const connection: SshConnection = {
    id: "brian@dev.internal",
    host: "dev-brian",
    controlPath: "/tmp/tend-ssh-501/master.ctl",
    ensureMaster: async () => {},
    runRemote: async (argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-preflight") return result(0)
      if (argv.includes("tend-user-environment-probe")) {
        return result(0, "tend-user-environment-ready\n")
      }
      if (argv.includes("tend-user-home-probe")) {
        return result(0, passwdRecord)
      }
      if (argv[3] === "tend-remote-state-authority") {
        authorityStarted()
        return new Promise<SshCommandResult>(() => {})
      }
      return result(1)
    },
    spawnRemote: async () => {
      throw new Error("no holder")
    },
    forward: async () => {},
    wrapAttach: (command) => command,
  }
  const provisioner = createRemoteDaemonProvisioner({
    ...options(connection, async () => {
      artifactReads += 1
      return defaultRuntime
    }),
  })
  const deployment = provisioner.deploy()
  const deploymentFailure = deployment.catch((error) => error)
  await started

  await expect(provisioner.stop()).resolves.toBeUndefined()
  await expect(deploymentFailure).resolves.toBeInstanceOf(MachineUnavailable)
  expect(artifactReads).toBe(0)
})

describe("remote Tend daemon provisioning", () => {
  test("production ordering installs one reachable forward after joining a healthy daemon", async () => {
    const runtimeDirectory = await mkdtemp("/tmp/t-p-")
    const localSocketPath = `${runtimeDirectory}/remote.sock`
    const calls: string[][] = []
    let finishMaster!: (exitCode: number) => void
    let lockHeld = false
    let forwardedServer: ReturnType<typeof Bun.serve> | undefined
    const transport: SshProcessRunner = {
      run: async (argv) => {
        calls.push([...argv])
        if (argv[1] === "-G") {
          return result(0, "hostname dev.internal\nuser brian\n")
        }
        if (argv.includes("check")) return result(0)
        if (argv.includes("forward")) {
          const mapping = argv[argv.indexOf("-L") + 1]!
          const separator = mapping.indexOf(":")
          expect(mapping.slice(separator + 1)).toBe(
            "/tmp/tend-daemon-1000/tend.sock",
          )
          forwardedServer = Bun.serve({
            unix: mapping.slice(0, separator),
            fetch: () => Response.json({ status: "reachable" }),
          })
          return result(0)
        }
        const remote = argv.at(-1) ?? ""
        if (remote.includes("'uname' '-s'")) return result(0, "Linux\n")
        if (remote.includes("'uname' '-m'")) return result(0, "x86_64\n")
        if (remote.includes("'id' '-u'")) return result(0, "1000\n")
        if (remote.includes("'tend-preflight'")) return result(0)
        if (remote.includes("'tend-user-environment-probe'")) {
          return result(0, "tend-user-environment-ready\n")
        }
        if (remote.includes("'tend-user-home-probe'")) {
          return result(0, passwdRecord)
        }
        if (remote.includes("'tend-remote-state-authority'")) {
          return result(0, "legacy-v1\n")
        }
        if (remote.includes("'tend-root-inspect'")) return result(0)
        if (remote.includes("'tend-gate-inspect'")) return result(0)
        if (remote.includes("'tend-lock-inspect'")) {
          return result(0, lockHeld ? "mine\n" : "missing\n")
        }
        if (remote.includes("'tend-recovery-mutation-check'")) {
          return result(0)
        }
        if (remote.includes("'tend-recovery-previous-inspect'")) {
          return result(0, "no-previous\n")
        }
        if (
          remote.includes("'tend-lock-recover'") ||
          remote.includes("'tend-gc'")
        ) {
          return result(0)
        }
        if (remote.includes("'tend-recover'")) return result(0, "valid\n")
        if (remote.includes("'tend-previous-build-orphans'")) return result(0, "previous-build-orphans-cleared-v1\n")
        if (remote.includes("tend-prepare")) return result(0)
        if (remote.includes("/v1/health")) return result(0, health())
        if (argv.includes("exit")) return result(0)
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      spawn: (argv): SshProcess => {
        if ((argv.at(-1) ?? "").includes("'tend-lock-holder'")) {
          lockHeld = true
          let finishLock!: (exitCode: number) => void
          return {
            exited: new Promise((resolve) => {
              finishLock = resolve
            }),
            releaseStdin: () => {
              lockHeld = false
              finishLock(0)
            },
            kill: () => {
              lockHeld = false
              finishLock(0)
            },
          }
        }
        return {
          exited: new Promise((resolve) => {
            finishMaster = resolve
          }),
          kill: () => finishMaster(0),
        }
      },
    }
    const pool = createSshConnectionPool({
      timers: testClock({ startsAt: 0 }).timers, now: () => 0,
      scope: provisionerScope,
      runner: transport,
      uid: process.getuid?.() ?? 0,
      runtimeDirectory,
    })

    try {
      const connection = await pool.connection("dev-brian")
      const provisioner = createRemoteDaemonProvisioner({
        ...options(connection, async () => {
          throw new Error("the carried runtime must not be read")
        }),
        readArtifactDescriptor: async () => defaultDescriptor,
        readRuntimeArchive: async () => {
          throw new Error("the carried runtime must not be read")
        },
        readDaemonBundle: async () => {
          throw new Error("the carried daemon must not be read")
        },
        localSocketPath,
      })

      expect(await provisioner.deploy()).toEqual({
        machineId: "brian@dev.internal",
        socketPath: localSocketPath,
      })
      expect(calls.filter((argv) => argv.includes("forward"))).toHaveLength(1)
      await expect(
        fetch("http://tend.local/health", { unix: localSocketPath }).then(
          (response) => response.json(),
        ),
      ).resolves.toEqual({ status: "reachable" })
    } finally {
      await pool.stop()
      await forwardedServer?.stop(true)
      await unlink(localSocketPath).catch(() => undefined)
      await rmdir(runtimeDirectory)
    }
  })

  test("release explicitly stops the exact remote holder when the local SSH slave exits first", async () => {
    const calls: string[][] = []
    const forwards: Array<[string, string]> = []
    let remoteLockToken: string | undefined
    let finishLocalHolder!: (exitCode: number) => void
    const connection: SshConnection = {
      id: "brian@dev.internal",
      host: "dev-brian",
      controlPath: "/tmp/tend-ssh-501/master.ctl",
      ensureMaster: async () => {},
      runRemote: async (argv) => {
        const command = transactionCommandArgv(argv)
        calls.push([...command])
        if (command[0] === "uname" && command[1] === "-s")
          return result(0, "Linux\n")
        if (command[0] === "uname" && command[1] === "-m")
          return result(0, "x86_64\n")
        if (command[0] === "id" && command[1] === "-u")
          return result(0, "1000\n")
        if (
          command[3] === "tend-preflight" ||
          command[3] === "tend-root-inspect" ||
          command[3] === "tend-gate-inspect" ||
          command[3] === "tend-recovery-mutation-check" ||
          command[3] === "tend-gc"
        ) {
          return result(0)
        }
        if (command.includes("tend-user-environment-probe")) {
          return result(0, "tend-user-environment-ready\n")
        }
        if (command.includes("tend-user-home-probe")) {
          return result(0, passwdRecord)
        }
        if (command[3] === "tend-remote-state-authority") {
          return result(0, "legacy-v1\n")
        }
        if (command[3] === "tend-lock-inspect") {
          return result(
            0,
            remoteLockToken === undefined
              ? "missing\n"
              : remoteLockToken === command[7]
                ? "mine\n"
                : "busy\n",
          )
        }
        if (command[3] === "tend-lock-stop") {
          if (remoteLockToken === undefined) {
            throw new Error("lock stop was issued without a remote owner")
          }
          expect(command[7]).toBe(remoteLockToken)
          remoteLockToken = undefined
          return result(0)
        }
        if (command[3] === "tend-recover") return result(0, "valid\n")
        if (command[3] === "tend-recovery-previous-inspect") return result(0, "no-previous\n")
        if (command[3] === "tend-previous-build-orphans") return result(0, "previous-build-orphans-cleared-v1\n")
        if (command[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      spawnRemote: async (argv) => {
        calls.push([...argv])
        remoteLockToken = argv[7]
        return {
          exited: new Promise((resolve) => {
            finishLocalHolder = resolve
          }),
          releaseStdin: () => finishLocalHolder(0),
          kill: () => finishLocalHolder(0),
        }
      },
      forward: async (local, remote) => {
        forwards.push([local, remote])
      },
      wrapAttach: (command) => command,
    }

    await expect(
      createRemoteDaemonProvisioner({
        ...options(connection, async () => defaultRuntime),
        readArtifactDescriptor: async () => defaultDescriptor,
        readRuntimeArchive: async () => {
          throw new Error("the carried runtime must not be read")
        },
        readDaemonBundle: async () => {
          throw new Error("the carried daemon must not be read")
        },
      }).deploy(),
    ).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(calls.filter((argv) => argv[3] === "tend-lock-stop")).toHaveLength(1)
    expect(forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ])
  })

  test("a matching healthy daemon is joined without reading or uploading the carried binary", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, health())
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => defaultRuntime),
      readArtifactDescriptor: async () => defaultDescriptor,
      readRuntimeArchive: async () => {
        binaryRead = true
        return defaultRuntimeArchive
      },
      readDaemonBundle: async () => {
        binaryRead = true
        return defaultDaemonBundle
      },
    })

    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(binaryRead).toBe(false)
    expect(fake.calls.some((call) => call.argv[3] === "tend-recover")).toBe(
      true,
    )
    expect(fake.calls.some((call) => call.argv[3] === "tend-gc")).toBe(true)
    expect(fake.forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ])
  })

  test("cache maintenance cannot withhold an exact healthy daemon channel", async () => {
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      result(0),
      () => result(1),
    )

    await expect(
      createRemoteDaemonProvisioner(
        options(fake.connection, async () => defaultRuntime),
      ).deploy(),
    ).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fake.calls.filter((call) => call.argv[3] === "tend-gc")).toHaveLength(
      1,
    )
    expect(fake.forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", "/tmp/tend-daemon-1000/tend.sock"],
    ])
  })

  test("cache maintenance cannot withhold a freshly converged daemon channel", async () => {
    let started = false
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") {
          return started ? result(0, health()) : result(7)
        }
        if (argv[3] === "tend-artifact-state") return result(2)
        if (argv[3] === "tend-start") started = true
        return result(0)
      },
      result(0),
      () => result(1),
    )

    await expect(
      createRemoteDaemonProvisioner(
        options(fake.connection, async () => defaultRuntime),
      ).deploy(),
    ).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(started).toBe(true)
    expect(fake.forwards).toHaveLength(1)
  })

  test("retained cache maintenance failure joins the next real deployment failure", async () => {
    const primaryFailure = new Error("transport failed before convergence")
    let systemChecks = 0
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          systemChecks += 1
          if (systemChecks > 1) throw primaryFailure
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      result(0),
      () => result(1),
    )
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => defaultRuntime),
    )

    await expect(provisioner.deploy()).resolves.toBeDefined()
    const failure = await provisioner.deploy().catch((error: unknown) => error)

    expect(failure).toBeInstanceOf(AggregateError)
    expect((failure as AggregateError).errors[0]).toBe(primaryFailure)
    const maintenance = (failure as AggregateError).errors[1] as MachineUnavailable
    expect(maintenance).toBeInstanceOf(MachineUnavailable)
    expect(maintenance.machineId).toBe("brian@dev.internal")
    expect(String(maintenance.cause)).toContain("tend-gc")
  })

  test("retained cache maintenance does not turn transient unavailability fatal", async () => {
    const transientFailure = new MachineUnavailable({
      machineId: "brian@dev.internal",
    })
    const fatalFailure = new Error("forward custody became ambiguous")
    let forwardCalls = 0
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      result(0),
      () => result(1),
      () => {
        forwardCalls += 1
        if (forwardCalls === 2) throw transientFailure
        if (forwardCalls === 3) throw fatalFailure
      },
    )
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => defaultRuntime),
    )

    await expect(provisioner.deploy()).resolves.toBeDefined()
    const transient = await provisioner
      .deploy()
      .catch((error: unknown) => error)
    const fatal = await provisioner.deploy().catch((error: unknown) => error)

    expect(transient).toBe(transientFailure)
    expect(transient).not.toBeInstanceOf(AggregateError)
    expect(fatal).toBeInstanceOf(AggregateError)
    expect((fatal as AggregateError).errors[0]).toBe(fatalFailure)
    const maintenance = (fatal as AggregateError).errors[1] as MachineUnavailable
    expect(maintenance).toBeInstanceOf(MachineUnavailable)
    expect(maintenance.machineId).toBe("brian@dev.internal")
    expect(String(maintenance.cause)).toContain("tend-gc")
  })

  test("successful cache maintenance clears its retained failure", async () => {
    const primaryFailure = new Error("transport failed after maintenance healed")
    let systemChecks = 0
    let gcCalls = 0
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          systemChecks += 1
          if (systemChecks > 2) throw primaryFailure
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      result(0),
      () => result(gcCalls++ === 0 ? 1 : 0),
    )
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => defaultRuntime),
    )

    await expect(provisioner.deploy()).resolves.toBeDefined()
    await expect(provisioner.deploy()).resolves.toBeDefined()
    const failure = await provisioner.deploy().catch((error: unknown) => error)

    expect(failure).toBe(primaryFailure)
  })

  test("stop cancellation during cache maintenance is not retained as a failure", async () => {
    let gcStarted!: () => void
    const started = new Promise<void>((resolve) => {
      gcStarted = resolve
    })
    const fake = fakeConnection(
      (argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") return result(0, health())
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      },
      result(0),
      (signal) => {
        gcStarted()
        return new Promise<SshCommandResult>((resolve) => {
          signal?.addEventListener("abort", () => resolve(result(1)), {
            once: true,
          })
        })
      },
    )
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => defaultRuntime),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await started

    await expect(provisioner.stop()).resolves.toBeUndefined()
    const failure = await deployment

    expect(failure).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
    expect(failure).not.toBeInstanceOf(AggregateError)
    expect(fake.forwards).toEqual([])
  })

  test.each([
    ["absent", null],
    ["different", "a".repeat(64)],
  ] as const)(
    "a same-build daemon with %s artifact generation is replaced",
    async (_case, reportedGeneration) => {
      let retired = false
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") {
          return result(
            0,
            health(
              "0.1.8",
              retired ? defaultGeneration : reportedGeneration,
            ),
          )
        }
        if (argv[3] === "tend-artifact-state") return result(2)
        if (argv[3] === "tend-retire") retired = true
        return result(0)
      })
      const provisioner = createRemoteDaemonProvisioner({
        ...options(fake.connection, async () => defaultRuntime),
        readArtifactDescriptor: async () => defaultDescriptor,
        readRuntimeArchive: async () => defaultRuntimeArchive,
        readDaemonBundle: async () => defaultDaemonBundle,
      })

      await expect(provisioner.deploy()).resolves.toEqual({
        machineId: "brian@dev.internal",
        socketPath: "/tmp/tend-ssh-501/remote.sock",
      })
      expect(retired).toBe(true)
      expect(
        fake.calls
          .filter((call) => call.stdin instanceof Uint8Array)
          .map((call) => call.stdin),
      ).toEqual([defaultRuntimeArchive, defaultDaemonBundle])
      const manifest = fake.calls.find(
        (call) => call.argv[3] === "tend-active-manifest-write",
      )
      expect(manifest?.argv.slice(-2)).toEqual([
        defaultDescriptor.runtime.sha256,
        defaultDescriptor.daemonBundle.sha256,
      ])
    },
  )

  test("exact generation adoption reads only descriptor metadata", async () => {
    const runtime = new Uint8Array([1])
    const runtimeArchive = Bun.gzipSync(runtime)
    const daemonBundle = new TextEncoder().encode("daemon bundle")
    const descriptor = describeLinuxArtifact({
      runtime,
      runtimeArchive,
      daemonBundle,
    })
    const generation = deriveArtifactGeneration(
      descriptor.runtime.sha256,
      descriptor.daemonBundle.sha256,
    )
    let descriptorReads = 0
    let binaryReads = 0
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return result(0, health("0.1.8", generation))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => runtime),
      readArtifactDescriptor: async () => {
        descriptorReads += 1
        return descriptor
      },
      readRuntimeArchive: async () => {
        binaryReads += 1
        return runtimeArchive
      },
      readDaemonBundle: async () => {
        binaryReads += 1
        return daemonBundle
      },
    })

    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(descriptorReads).toBe(1)
    expect(binaryReads).toBe(0)
    expect(fake.calls.some((call) => call.stdin !== undefined)).toBe(false)
    expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(
      false,
    )
  })

  test.each([
    { artifactGeneration: "A".repeat(64) },
    { artifactGeneration: "a".repeat(64), extra: true },
  ])(
    "present malformed or extended health identity is refused: %o",
    async (extension) => {
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s")
          return result(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return result(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u")
          return result(0, "1000\n")
        if (argv[0] === "curl") {
          return result(
            0,
            `${JSON.stringify({
              protocolVersion: 1,
              daemonInstanceId: "daemon-remote",
              buildId: "0.1.8",
              ...extension,
              status: "ready",
            })}\n200\n`,
          )
        }
        return result(0)
      })

      await expect(
        createRemoteDaemonProvisioner(
          options(fake.connection, async () => new Uint8Array([1])),
        ).deploy(),
      ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
      expect(
        fake.calls.some((call) => call.argv[3] === "tend-retire"),
      ).toBe(false)
    },
  )

  test("the remote root is owner-held before even a matching socket is trusted", async () => {
    let healthProbed = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(1)
      if (argv[0] === "curl") {
        healthProbed = true
        return result(0, health())
      }
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    }, result(1))
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(healthProbed).toBe(false)
  })

  test("an explicit isolated Tend root carries every remote daemon path", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, health())
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      remoteRoot: "/tmp/tend-arc-f-smoke-4f3b2a1c",
    })

    await provisioner.deploy()

    expect(fake.calls.find((call) => call.argv[0] === "curl")?.argv).toContain(
      "/tmp/tend-arc-f-smoke-4f3b2a1c/tend.sock",
    )
    expect(fake.forwards).toEqual([
      [
        "/tmp/tend-ssh-501/remote.sock",
        "/tmp/tend-arc-f-smoke-4f3b2a1c/tend.sock",
      ],
    ])
    expect(
      fake.calls.some(
        (call) =>
          call.argv.includes("tend-user-home-probe") ||
          call.argv.includes("tend-remote-state-authority"),
      ),
    ).toBe(false)
    const preflight = fake.calls.find(
      (call) => call.argv[3] === "tend-preflight",
    )
    expect(preflight?.argv[2]).not.toContain("getent")
  })

  test("replacement, launch, health, and forwarding share one literal daemon identity", async () => {
    const root = "/tmp/tend-plan-trace-a1"
    const daemonArgv = [
      `${root}/active/runtime`,
      `${root}/active/daemon.mjs`,
      "--socket-path",
      `${root}/tend.sock`,
      "--stations-directory",
      `${root}/hosted-stations`,
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      `${root}/active/manifest`,
    ]
    let started = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return result(0, health(started ? "0.1.8" : "0.1.7"))
      }
      if (argv[3] === "tend-artifact-state") return result(0)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      remoteRoot: root,
    })

    await provisioner.deploy()

    const healthCalls = fake.calls.filter((call) => call.argv[0] === "curl")
    expect(healthCalls.length).toBeGreaterThanOrEqual(2)
    for (const call of healthCalls) {
      expect(call.argv).toContain(`${root}/tend.sock`)
    }
    expect(fake.calls.find((call) => call.argv[3] === "tend-retire")?.argv)
      .toEqual([
        "sh",
        "-c",
        expect.stringContaining('printf \'%s\\0\' "$@"'),
        "tend-retire",
        `${root}/tend.sock.lock`,
        "1000",
        "/proc",
        "kill",
        ...daemonArgv,
      ])
    expect(fake.calls.find((call) => call.argv[3] === "tend-start")?.argv)
      .toEqual([
        "sh",
        "-c",
        expect.any(String),
        "tend-start",
        "/bin/sh",
        "-lc",
        'exec "$@"',
        "tend-user-command",
        ...daemonArgv,
      ])
    expect(fake.forwards).toEqual([
      ["/tmp/tend-ssh-501/remote.sock", `${root}/tend.sock`],
      ["/tmp/tend-ssh-501/remote.sock", `${root}/tend.sock`],
    ])
  })

  test("failed-start cleanup receives the exact daemon and login-launch identities", async () => {
    const root = "/tmp/tend-plan-failed-start-a1"
    const daemonArgv = [
      `${root}/active/runtime`,
      `${root}/active/daemon.mjs`,
      "--socket-path",
      `${root}/tend.sock`,
      "--stations-directory",
      `${root}/hosted-stations`,
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      `${root}/active/manifest`,
    ]
    const launcherArgv = [
      "/bin/sh",
      "-lc",
      'exec "$@"',
      "tend-user-command",
      ...daemonArgv,
    ]
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(7)
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(0)
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      remoteRoot: root,
    })

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )

    expect(
      fake.calls.find((call) => call.argv[3] === "tend-start-retire")?.argv,
    ).toEqual([
      "sh",
      "-c",
      expect.stringContaining("daemon_argc=$5"),
      "tend-start-retire",
      "4242",
      "1000",
      "/proc",
      "kill",
      String(daemonArgv.length),
      ...daemonArgv,
      ...launcherArgv,
    ])
    expect(fake.forwards).toEqual([])
  })

  test("a first install transfers the compressed runtime and daemon bundle, then starts their exact active pair", async () => {
    const runtime = new Uint8Array([0, 1, 2, 255])
    const runtimeArchive = Bun.gzipSync(runtime)
    const daemonBundle = new TextEncoder().encode("console.log('daemon')")
    const descriptor = describeLinuxArtifact({
      runtimeArchive,
      runtime,
      daemonBundle,
    })
    const generation = deriveArtifactGeneration(
      descriptor.runtime.sha256,
      descriptor.daemonBundle.sha256,
    )
    let started = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return started ? result(0, health("0.1.8", generation)) : result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const splitOptions = {
      ...options(fake.connection, async () => new Uint8Array([0])),
      readArtifactDescriptor: async () => descriptor,
      readRuntimeArchive: async () => runtimeArchive,
      readDaemonBundle: async () => daemonBundle,
    }
    const provisioner = createRemoteDaemonProvisioner(splitOptions)

    await provisioner.deploy()

    const uploads = fake.calls.filter(
      (call) => call.stdin instanceof Uint8Array,
    )
    expect(uploads.map((upload) => upload.stdin)).toEqual([
      runtimeArchive,
      daemonBundle,
    ])
    expect(uploads.map((upload) => upload.argv[3])).toEqual([
      "tend-upload-runtime",
      "tend-upload-bundle",
    ])
    expect(uploads[0]?.argv[4]).toMatch(
      /^\/tmp\/tend-daemon-1000\/artifacts\/bun-1\.3\.5-[0-9a-f]{64}\.incoming-[0-9a-f]{16}\/runtime\.gz$/,
    )
    expect(uploads[1]?.argv[4]).toMatch(
      /^\/tmp\/tend-daemon-1000\/artifacts\/daemon-0\.1\.8-[0-9a-f]{64}\.incoming-[0-9a-f]{16}\/daemon\.mjs$/,
    )
    expect(fake.calls.some((call) => call.argv[2]?.includes("gzip -cd"))).toBe(
      true,
    )
    const runtimeInstall = fake.calls.find(
      (call) => call.argv[3] === "tend-install-runtime",
    )
    expect(runtimeInstall?.argv[2]).toContain(
      'gzip -cd -- "$2" | head -c "$(( $8 + 1 ))" > "$3"',
    )
    expect(runtimeInstall?.argv[2]).toContain('rm -f -- "$2"')
    expect(runtimeInstall?.argv.slice(-3)).toEqual([
      String(runtimeArchive.byteLength),
      "4",
      expect.stringContaining("/artifacts/bun-1.3.5-"),
    ])
    const runtimeProbe = fake.calls.find(
      (call) =>
        call.argv[3] === "tend-artifact-state" &&
        call.argv[5]?.endsWith("/runtime"),
    )
    expect(runtimeProbe?.argv[2]).not.toContain("gzip")
    expect(runtimeProbe?.argv.slice(-2)).toEqual(["4", "700"])
    const bundleProbe = fake.calls.find(
      (call) =>
        call.argv[3] === "tend-artifact-state" &&
        call.argv[5]?.endsWith("/daemon.mjs"),
    )
    expect(bundleProbe?.argv.slice(-2)).toEqual([
      String(daemonBundle.byteLength),
      "600",
    ])
    const promote = fake.calls.find(
      (call) => call.argv[3] === "tend-active-promote",
    )
    expect(promote?.argv.slice(-2)).toEqual([
      "4",
      String(daemonBundle.byteLength),
    ])

    const start = fake.calls.find((call) => call.argv[3] === "tend-start")
    expect(start?.argv).toContain("--artifact-manifest-path")
    expect(start?.argv).toContain(
      "/tmp/tend-daemon-1000/active/manifest",
    )

    expect(fake.forwards).toHaveLength(1)
  })

  test.each(["runtime archive", "daemon bundle"] as const)(
    "the descriptor pins the exact packaged %s before remote artifact mutation",
    async (corrupted) => {
      const runtime = new Uint8Array([1])
      const runtimeArchive = Bun.gzipSync(runtime)
      const daemonBundle = new TextEncoder().encode("daemon")
      const carriedRuntimeArchive =
        corrupted === "runtime archive"
          ? Bun.gzipSync(new Uint8Array([2]))
          : runtimeArchive
      const carriedDaemonBundle =
        corrupted === "daemon bundle"
          ? new TextEncoder().encode("other daemon")
          : daemonBundle
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s")
          return result(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return result(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u")
          return result(0, "1000\n")
        if (argv[0] === "curl") return result(7)
        if (argv[3] === "tend-artifact-state") return result(2)
        return result(0)
      })
      const provisioner = createRemoteDaemonProvisioner({
        ...options(fake.connection, async () => runtime),
        readArtifactDescriptor: async () =>
          describeLinuxArtifact({ runtime, runtimeArchive, daemonBundle }),
        readRuntimeArchive: async () => carriedRuntimeArchive,
        readDaemonBundle: async () => carriedDaemonBundle,
      })

      await expect(provisioner.deploy()).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
      expect(
        fake.calls.some((call) => call.argv[3] === "tend-artifact-state"),
      ).toBe(false)
    },
  )

  test("descriptor failures use the existing unavailable machine copy", async () => {
    let descriptorReads = 0
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m")
        return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(7)
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      readArtifactDescriptor: async () => {
        descriptorReads += 1
        throw new Error("package descriptor details must not escape")
      },
    })

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(descriptorReads).toBe(1)
  })

  test("a remote daemon runs in the user's existing login environment without changing it", async () => {
    const root = await mkdtemp("/tmp/tend-login-env-")
    const home = join(root, "home")
    const bin = join(home, ".local", "bin")
    const configDirectory = join(home, ".config", "zellij")
    const profile = join(home, ".profile")
    const zellij = join(bin, "zellij")
    const config = join(configDirectory, "config.kdl")
    const runtime = join(root, "active", "runtime")
    const bundle = join(root, "active", "daemon.mjs")
    const evidence = `${root}/tend.sock.evidence`
    const profileContents = `export PATH="$HOME/.local/bin:$PATH"\nexport ZELLIJ_CONFIG_FILE="$HOME/.config/zellij/config.kdl"\nexport TEND_LOGIN_SENTINEL=login-environment-loaded\n`
    const zellijContents = `#!/bin/sh
set -eu
printf '%s:%s\n' "$(cat "$ZELLIJ_CONFIG_FILE")" "$TEND_LOGIN_SENTINEL"
`
    const configContents = "user-zellij-config\n"
    await Promise.all([
      mkdir(bin, { recursive: true }),
      mkdir(configDirectory, { recursive: true }),
      mkdir(join(root, "active"), { recursive: true }),
    ])
    await Promise.all([
      writeFile(profile, profileContents, { mode: 0o600 }),
      writeFile(zellij, zellijContents, { mode: 0o700 }),
      writeFile(config, configContents, { mode: 0o600 }),
      writeFile(
        runtime,
        `#!/bin/sh
set -eu
socket=
while [ "$#" -gt 0 ]; do
  if [ "$1" = --socket-path ]; then socket=$2; shift 2; continue; fi
  shift
done
resolved=$(command -v zellij || true)
configured=$(printenv ZELLIJ_CONFIG_FILE 2>/dev/null || true)
sentinel=$(printenv TEND_LOGIN_SENTINEL 2>/dev/null || true)
probe=$(zellij --version 2>/dev/null || true)
printf 'pid=%s\nhome=%s\nsentinel=%s\nzellij=%s\nconfig=%s\nprobe=%s\n' "$$" "$HOME" "$sentinel" "$resolved" "$configured" "$probe" > "$socket.evidence"
`,
        { mode: 0o700 },
      ),
      writeFile(bundle, "daemon", { mode: 0o600 }),
    ])
    await Promise.all([chmod(zellij, 0o700), chmod(runtime, 0o700)])
    const snapshotUserSetup = async () => ({
      directories: await Promise.all(
        [
          home,
          join(home, ".local"),
          bin,
          join(home, ".config"),
          configDirectory,
        ].map(async (directory) => (await readdir(directory)).sort()),
      ),
      files: await Promise.all(
        [profile, zellij, config].map(async (path) => ({
          contents: await readFile(path, "utf8"),
          mode: (await stat(path)).mode & 0o777,
        })),
      ),
    })
    const userSetupBefore = await snapshotUserSetup()

    try {
      const remoteEnvironment = {
        HOME: home,
        LOGNAME: "tend-test",
        PATH: "/usr/bin:/bin",
        SHELL: "/bin/sh",
        USER: "tend-test",
      }
      let startReturned = false
      let launcherPid = ""
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") {
          return result(0, "Linux\n")
        }
        if (argv[0] === "uname" && argv[1] === "-m") {
          return result(0, "x86_64\n")
        }
        if (argv[0] === "id" && argv[1] === "-u") {
          return result(0, "1000\n")
        }
        if (argv[0] === "curl") {
          return startReturned ? result(0, health()) : result(7)
        }
        if (argv[3] === "tend-start") {
          const launched = Bun.spawnSync(argv.slice(4), {
            env: remoteEnvironment,
            stdout: "pipe",
            stderr: "pipe",
          })
          expect({
            exitCode: launched.exitCode,
            stdout: new TextDecoder().decode(launched.stdout),
            stderr: new TextDecoder().decode(launched.stderr),
          }).toEqual({ exitCode: 0, stdout: "", stderr: "" })
          launcherPid = String(launched.pid)
          startReturned = launched.exitCode === 0
          return result(
            launched.exitCode,
            `${launcherPid}\n`,
            "",
          )
        }
        return result(0)
      })
      const provisioner = createRemoteDaemonProvisioner({
        ...options(fake.connection, async () => new Uint8Array([1])),
        remoteRoot: root,
        sleep: (milliseconds) => Bun.sleep(Math.min(milliseconds, 10)),
      })

      await provisioner.deploy()

      for (
        let attempt = 0;
        attempt < 100 && !existsSync(evidence);
        attempt += 1
      ) {
        await Bun.sleep(10)
      }

      expect(await readFile(evidence, "utf8")).toBe(
        `pid=${launcherPid}\nhome=${home}\nsentinel=login-environment-loaded\nzellij=${zellij}\nconfig=${config}\nprobe=user-zellij-config:login-environment-loaded\n`,
      )
      expect(await snapshotUserSetup()).toEqual(userSetupBefore)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  test("a mismatched Tend is replaced only through exact owner, active-pair, and argv identity", async () => {
    const runtime = new Uint8Array([42])
    const descriptor = describeLinuxArtifact({
      runtime,
      runtimeArchive: Bun.gzipSync(runtime),
      daemonBundle: defaultDaemonBundle,
    })
    const generation = deriveArtifactGeneration(
      descriptor.runtime.sha256,
      descriptor.daemonBundle.sha256,
    )
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some(
          (call) => call.argv[3] === "tend-retire",
        )
        return result(
          0,
          health(alreadyRetired ? "0.1.8" : "0.1.6", generation),
        )
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => runtime),
    )

    await provisioner.deploy()

    const retire = fake.calls.find((call) => call.argv[3] === "tend-retire")
    expect(retire?.argv[2]).toContain(
      '^{"version":1,"pid":\\([1-9][0-9]*\\),"uid":\\([0-9][0-9]*\\)}$',
    )
    expect(retire?.argv[2]).toContain('readlink "$proc_root/$pid/exe"')
    expect(retire?.argv[2]).toContain('cmp -s - "$proc_root/$pid/cmdline"')
    expect(retire?.argv[2]).toContain('[ ! -L "$bundle" ]')
    expect(retire?.argv[2]).toContain(`[ "$(stat -c %s "$1")" -le 128 ]`)
    expect(retire?.argv[2]).toContain('"$signal_command" -TERM "$pid"')
    expect(retire?.argv[2]).toContain(`"$signal_command" -KILL "$pid"
  attempt=0
  while process_is_exact "$@" && [ "$attempt" -lt 10 ]`)
    expect(retire?.argv[2]).toContain(
      `if process_is_exact "$@"; then exit 1; fi`,
    )
    expect(retire?.argv.slice(3)).toEqual([
      "tend-retire",
      "/tmp/tend-daemon-1000/tend.sock.lock",
      "1000",
      "/proc",
      "kill",
      "/tmp/tend-daemon-1000/active/runtime",
      "/tmp/tend-daemon-1000/active/daemon.mjs",
      "--socket-path",
      "/tmp/tend-daemon-1000/tend.sock",
      "--stations-directory",
      "/tmp/tend-daemon-1000/hosted-stations",
      "--machine-id",
      "brian@dev.internal",
      "--artifact-manifest-path",
      "/tmp/tend-daemon-1000/active/manifest",
    ])
  })

  test("a legacy remote without the update hold route is left running", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health("0.1.7"))
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => defaultRuntime),
      openUpdateHold: async () => { throw new Error("The remote daemon has no update hold route.") },
    })
    await expect(provisioner.deploy()).rejects.toThrow(/no update hold route/)
    expect(fake.calls.some(call => call.argv[3] === "tend-retire")).toBe(false)
    expect(fake.calls.some(call => call.argv[3] === "tend-active-promote")).toBe(false)
  })

  test("a refused exact legacy retirement releases its force hold without shutting down the daemon", async () => {
    const fake = fakeConnection(argv => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health("0.1.7"))
      return result(0)
    })
    const run = fake.connection.runRemote
    fake.connection.runRemote = (argv, options) =>
      transactionCommandArgv(argv)[3] === "tend-retire"
        ? Promise.resolve(result(1))
        : run(argv, options)
    let committed = 0
    let released = 0
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => defaultRuntime),
      openUpdateHold: async () => ({
        alive: () => true,
        commit: async () => { committed += 1 },
        close: async () => { released += 1 },
      }),
    })
    await expect(provisioner.deploy()).rejects.toThrow()
    expect(committed).toBe(0)
    expect(released).toBe(1)
    expect(fake.calls.some(call => call.argv[3] === "tend-active-promote")).toBe(false)
  })

  test("a newer remote Tend is joined as it stands and the channel names the skew", async () => {
    const log = recordingLog()
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return result(
          0,
          health("0.1.9", deriveArtifactGeneration(defaultDescriptor.runtime.sha256, "0".repeat(64))),
        )
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      log,
    })

    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
      skew: { remoteBuildId: "0.1.9", localBuildId: "0.1.8" },
    })
    expect(
      fake.calls.filter((call) =>
        ["tend-retire", "tend-start", "tend-retire-recovery"].includes(call.argv[3] ?? ""),
      ),
    ).toEqual([])
    expect(fake.calls.filter((call) => call.stdin instanceof Uint8Array)).toEqual([])
    expect(fake.forwards).toHaveLength(1)
    expect(log.lines).toEqual([
      {
        level: "warn",
        message:
          "dev-brian runs Tend 0.1.9; this Tend is 0.1.8 and did not downgrade it. Upgrade this Tend, or choose the downgrade explicitly.",
        detail: undefined,
      },
      { level: "info", message: "Deployed the Tend daemon to dev-brian in 0 ms.", detail: undefined },
    ])
  })

  test("an older prerelease remote is upgraded by order, not by inequality", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some((call) => call.argv[3] === "tend-retire")
        return result(0, health(alreadyRetired ? "0.0.1-alpha.16" : "0.0.1-alpha.9"))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      buildId: "0.0.1-alpha.16",
    })

    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(true)
  })

  test("a chosen downgrade replaces a newer legacy daemon", async () => {
    const stateDirectory = await remoteStateDirectory({})
    const fake = fakeConnection((argv) => {
      if (argv[3]?.startsWith("tend-state-before-")) return localStateCommands(stateDirectory)(argv)
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some((call) => call.argv[3] === "tend-retire")
        return result(0, health(alreadyRetired ? "0.1.8" : "0.1.9"))
      }
      return result(0)
    })
    let consumed = 0
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.1.9",
        consume: async () => {
          consumed += 1
          expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(false)
        },
        noteRemoteBuild: async () => {},
      },
    })

    await expect(provisioner.deploy()).resolves.toEqual({
      machineId: "brian@dev.internal",
      socketPath: "/tmp/tend-ssh-501/remote.sock",
    })
    expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(true)
    expect(consumed).toBe(1)
  })

  const legacyDowngrade = (
    stateDirectory: string,
    log: ReturnType<typeof recordingLog>,
    stateCommands: (argv: readonly string[]) => SshCommandResult = localStateCommands(stateDirectory),
  ) => {
    const fake = fakeConnection((argv) => {
      if (argv[3]?.startsWith("tend-state-before-")) return stateCommands(argv)
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some((call) => call.argv[3] === "tend-retire")
        return result(0, health(alreadyRetired ? "0.1.8" : "0.1.9"))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      log,
      downgradeChoice: {
        path: "/choice",
        read: async () => "0.1.9",
        consume: async () => {},
        noteRemoteBuild: async () => {},
      },
    })
    return { fake, provisioner }
  }

  test("the downgrade restores the state document the target build kept, after the newer daemon is retired and before the old one starts", async () => {
    const pre = stateWrittenBy("0.1.8", 40)
    const newer = stateWrittenBy("0.1.9", 44)
    const stateDirectory = await remoteStateDirectory({
      [STATE_DOCUMENT]: newer,
      [`${STATE_DOCUMENT}.1`]: stateWrittenBy("0.1.9", 43),
      [`${STATE_DOCUMENT}.2`]: stateWrittenBy("0.1.9", 42),
      [`${STATE_DOCUMENT}.3`]: stateWrittenBy("0.1.9", 41),
      [`${STATE_DOCUMENT}.before-0.1.8`]: pre,
    })
    const log = recordingLog()
    const { fake, provisioner } = legacyDowngrade(stateDirectory, log)

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(await filesIn(stateDirectory)).toEqual({
      [STATE_DOCUMENT]: pre,
      [`${STATE_DOCUMENT}.rolled-back-0.1.9`]: newer,
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.1`]: stateWrittenBy("0.1.9", 43),
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.2`]: stateWrittenBy("0.1.9", 42),
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.3`]: stateWrittenBy("0.1.9", 41),
    })
    const order = fake.calls.map((call) => call.argv[3])
    expect(order.indexOf("tend-retire")).toBeLessThan(order.indexOf("tend-state-before-restore"))
    expect(order.indexOf("tend-state-before-restore")).toBeLessThan(order.indexOf("tend-start"))
    expect(log.lines.map((line) => line.message)).toContain(
      "Restored the state document Tend 0.1.8 kept on dev-brian; the one Tend 0.1.9 wrote is set aside as state-document.json.rolled-back-0.1.9.",
    )
  })

  test("a second downgrade from a build rolled back from before sets its document aside under the next free name", async () => {
    const pre = stateWrittenBy("0.1.8", 50)
    const newer = stateWrittenBy("0.1.9", 54)
    const earlier = {
      [`${STATE_DOCUMENT}.rolled-back-0.1.9`]: stateWrittenBy("0.1.9", 44),
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.1`]: stateWrittenBy("0.1.9", 43),
    }
    const stateDirectory = await remoteStateDirectory({
      ...earlier,
      [STATE_DOCUMENT]: newer,
      [`${STATE_DOCUMENT}.1`]: stateWrittenBy("0.1.9", 53),
      [`${STATE_DOCUMENT}.before-0.1.8`]: pre,
    })
    const log = recordingLog()
    const { provisioner } = legacyDowngrade(stateDirectory, log)

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(await filesIn(stateDirectory)).toEqual({
      ...earlier,
      [STATE_DOCUMENT]: pre,
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.~2~`]: newer,
      [`${STATE_DOCUMENT}.rolled-back-0.1.9.~2~.1`]: stateWrittenBy("0.1.9", 53),
    })
    expect(log.lines.map((line) => line.message)).toContain(
      "Restored the state document Tend 0.1.8 kept on dev-brian; the one Tend 0.1.9 wrote is set aside as state-document.json.rolled-back-0.1.9.~2~.",
    )
  })

  test("a remote document that cannot be inspected leaves the newer daemon standing", async () => {
    const log = recordingLog()
    const { fake, provisioner } = legacyDowngrade(await remoteStateDirectory({}), log, () => result(1))

    await expect(provisioner.deploy()).rejects.toBeDefined()

    expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(false)
    expect(log.lines.map((line) => line.message)).toContain(
      "Could not read which Tend wrote the state document on dev-brian; it keeps Tend 0.1.9. Run tend rollback again to choose the downgrade once more.",
    )
  })

  test("a downgrade with no kept document leaves the remote state as it is and says so", async () => {
    const newer = stateWrittenBy("0.1.9", 44)
    const stateDirectory = await remoteStateDirectory({ [STATE_DOCUMENT]: newer })
    const log = recordingLog()
    const { fake, provisioner } = legacyDowngrade(stateDirectory, log)

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(await filesIn(stateDirectory)).toEqual({ [STATE_DOCUMENT]: newer })
    expect(fake.calls.some((call) => call.argv[3] === "tend-state-before-restore")).toBe(false)
    expect(log.lines.map((line) => line.message)).toContain(
      "dev-brian keeps no state document older than Tend 0.1.9; Tend 0.1.8 will refuse the one it has.",
    )
  })

  test("a downgrade whose remote document is already the target's restores nothing", async () => {
    const restored = stateWrittenBy("0.1.8", 40)
    const stateDirectory = await remoteStateDirectory({
      [STATE_DOCUMENT]: restored,
      [`${STATE_DOCUMENT}.before-0.1.7`]: stateWrittenBy("0.1.7", 30),
    })
    const { fake, provisioner } = legacyDowngrade(stateDirectory, recordingLog())

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(await readFile(join(stateDirectory, STATE_DOCUMENT), "utf8")).toBe(restored)
    expect(fake.calls.some((call) => call.argv[3] === "tend-state-before-restore")).toBe(false)
  })

  const missingDaemon = (
    stateDirectory: string,
    log: ReturnType<typeof recordingLog>,
    chosen: string | undefined,
  ) => {
    let started = false
    let consumed = 0
    const fake = fakeConnection((argv) => {
      if (argv[3]?.startsWith("tend-state-before-")) return localStateCommands(stateDirectory)(argv)
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return started ? result(0, health("0.1.8")) : result(7)
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      log,
      downgradeChoice: {
        path: "/choice",
        read: async () => (consumed === 0 ? chosen : undefined),
        consume: async () => { consumed += 1 },
        noteRemoteBuild: async () => {},
      },
    })
    return { fake, provisioner, consumed: () => consumed }
  }

  test("a downgrade chosen again while no daemon answers restores the kept document before the old daemon starts", async () => {
    const pre = stateWrittenBy("0.1.8", 40)
    const newer = stateWrittenBy("0.1.9", 44)
    const stateDirectory = await remoteStateDirectory({
      [STATE_DOCUMENT]: newer,
      [`${STATE_DOCUMENT}.before-0.1.8`]: pre,
    })
    const log = recordingLog()
    const { fake, provisioner, consumed } = missingDaemon(stateDirectory, log, "0.1.9")

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(await filesIn(stateDirectory)).toEqual({
      [STATE_DOCUMENT]: pre,
      [`${STATE_DOCUMENT}.rolled-back-0.1.9`]: newer,
    })
    expect(consumed()).toBe(1)
    const order = fake.calls.map((call) => call.argv[3])
    expect(order.indexOf("tend-state-before-restore")).toBeLessThan(order.indexOf("tend-start"))
    expect(log.lines.map((line) => line.message)).toContain(
      "Downgrading dev-brian from Tend 0.1.9 to 0.1.8, as chosen in /choice.",
    )
  })

  test("a missing daemon with no downgrade chosen never inspects the remote's kept documents", async () => {
    const newer = stateWrittenBy("0.1.9", 44)
    const stateDirectory = await remoteStateDirectory({ [STATE_DOCUMENT]: newer })
    const { fake, provisioner, consumed } = missingDaemon(stateDirectory, recordingLog(), undefined)

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(fake.calls.some((call) => call.argv[3]?.startsWith("tend-state-before-"))).toBe(false)
    expect(consumed()).toBe(0)
    expect(await filesIn(stateDirectory)).toEqual({ [STATE_DOCUMENT]: newer })
  })

  test("a missing daemon whose chosen downgrade names another build than the document's leaves the choice and the document alone", async () => {
    const restored = stateWrittenBy("0.1.8", 40)
    const stateDirectory = await remoteStateDirectory({
      [STATE_DOCUMENT]: restored,
      [`${STATE_DOCUMENT}.before-0.1.7`]: stateWrittenBy("0.1.7", 30),
    })
    const { fake, provisioner, consumed } = missingDaemon(stateDirectory, recordingLog(), "0.1.9")

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(consumed()).toBe(0)
    expect(fake.calls.some((call) => call.argv[3] === "tend-state-before-restore")).toBe(false)
    expect(await readFile(join(stateDirectory, STATE_DOCUMENT), "utf8")).toBe(restored)
  })

  test("a restore that fails after the newer daemon is retired says how to finish by hand or choose the downgrade again", async () => {
    const stateDirectory = await remoteStateDirectory({
      [STATE_DOCUMENT]: stateWrittenBy("0.1.9", 44),
      [`${STATE_DOCUMENT}.before-0.1.8`]: stateWrittenBy("0.1.8", 40),
    })
    const log = recordingLog()
    const { provisioner } = legacyDowngrade(stateDirectory, log, (argv) =>
      argv[3] === "tend-state-before-restore" ? result(1) : localStateCommands(stateDirectory)(argv))

    await expect(provisioner.deploy()).rejects.toBeDefined()

    expect(log.lines.map((line) => line.message)).toContain(
      `Could not restore the state document Tend 0.1.8 kept on dev-brian; Tend 0.1.8 will refuse the one Tend 0.1.9 wrote. Run tend rollback again to choose the downgrade once more, or on dev-brian move ${STATE_DOCUMENT}.before-0.1.8 over ${STATE_DOCUMENT}.`,
    )
  })

  test("an upgrade never inspects the remote's kept documents", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const alreadyRetired = fake.calls.some((call) => call.argv[3] === "tend-retire")
        return result(0, health(alreadyRetired ? "0.1.8" : "0.1.7"))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
    })

    await expect(provisioner.deploy()).resolves.toBeDefined()

    expect(fake.calls.some((call) => call.argv[3]?.startsWith("tend-state-before-"))).toBe(false)
  })

  test("a deploy records the build the remote runs, the adopted newer one included", async () => {
    const noted: string[] = []
    const choice = {
      path: "/choice",
      read: async () => undefined,
      consume: async () => {},
      noteRemoteBuild: async (buildId: string) => { noted.push(buildId) },
    }
    const standing = (build: string) => fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health(build))
      return result(0)
    })

    await createRemoteDaemonProvisioner({
      ...options(standing("0.1.9").connection, async () => new Uint8Array([1])),
      downgradeChoice: choice,
    }).deploy()
    await createRemoteDaemonProvisioner({
      ...options(standing("0.1.8").connection, async () => new Uint8Array([1])),
      downgradeChoice: choice,
    }).deploy()

    expect(noted).toEqual(["0.1.9", "0.1.8"])
  })

  test("a started daemon that never answers is given at least 60 s, then fails with the remote log tail", async () => {
    const log = recordingLog()
    const clock = fakeClock()
    const polls: number[] = []
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        polls.push(clock.now())
        return result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-log-tail") {
        return result(0, "2026-09-10T10:00:00.000Z error the state document at /x is not valid JSON\n")
      }
      if (argv[3] === "tend-artifact-state") return result(0)
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      ...clock,
      log,
    })

    const failure = await provisioner.deploy().then(
      () => { throw new Error("deploy must fail") },
      (error: unknown) => error,
    )
    expect(failure).toBeInstanceOf(RemoteDaemonNotReady)
    expect((failure as Error).message).toBe(
      'The machine "brian@dev.internal" is unreachable. The started daemon did not become ready within 120 s. ' +
        "Probed /v1/health. Last answer: /v1/health exited 7. " +
        "Remote daemon log tail:\n2026-09-10T10:00:00.000Z error the state document at /x is not valid JSON",
    )
    expect(polls.at(-1)! - polls[0]!).toBeGreaterThanOrEqual(60_000)
    expect(polls.length).toBeGreaterThan(30)
    expect(fake.calls.find((call) => call.argv[3] === "tend-log-tail")?.argv.slice(4)).toEqual([
      "/tmp/tend-daemon-1000/daemon.log",
      "40",
    ])
    expect(log.lines.slice(-2)).toEqual([{
      level: "error",
      message: 'The remote Tend daemon on "brian@dev.internal" did not become ready within 120 s.',
      detail: "Probed /v1/health. Last answer: /v1/health exited 7.\n2026-09-10T10:00:00.000Z error the state document at /x is not valid JSON",
    }, {
      level: "info",
      message: "The Tend daemon deploy to dev-brian stopped after 120275 ms.",
      detail: undefined,
    }])
    expect(fake.calls.some((call) => call.argv[3] === "tend-start-retire")).toBe(true)
  })

  test("a deploy logs the milliseconds it took on the injected clock", async () => {
    const log = recordingLog()
    const clock = fakeClock()
    let unanswered = 3
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        if (unanswered > 0) { unanswered -= 1; return result(7) }
        return result(0, health("0.1.8"))
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      ...clock,
      log,
    })
    const startedAt = clock.now()

    await expect(provisioner.deploy()).resolves.toBeDefined()
    const elapsed = clock.now() - startedAt
    expect(elapsed).toBeGreaterThan(0)
    expect(log.lines.filter((line) => line.message.startsWith("Deployed"))).toEqual([
      { level: "info", message: `Deployed the Tend daemon to dev-brian in ${elapsed} ms.`, detail: undefined },
    ])
  })

  test("a same-runtime Tend upgrade transfers only the new daemon bundle", async () => {
    const runtimeArchive = Bun.gzipSync(new Uint8Array([1, 2, 3]))
    const daemonBundle = new TextEncoder().encode("new daemon bundle")
    const descriptor = describeLinuxArtifact({
      runtimeArchive,
      runtime: new Uint8Array([1, 2, 3]),
      daemonBundle,
    })
    const generation = deriveArtifactGeneration(
      descriptor.runtime.sha256,
      descriptor.daemonBundle.sha256,
    )
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        const retired = fake.calls.some(
          (call) => call.argv[3] === "tend-retire",
        )
        return result(
          0,
          health(retired ? "0.1.8" : "0.1.6", generation),
        )
      }
      if (argv[3] === "tend-artifact-state") {
        return argv[5]?.endsWith("/runtime") ? result(0) : result(2)
      }
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([0])),
      readArtifactDescriptor: async () => descriptor,
      readRuntimeArchive: async () => runtimeArchive,
      readDaemonBundle: async () => daemonBundle,
    })

    await provisioner.deploy()

    const uploads = fake.calls.filter(
      (call) => call.stdin instanceof Uint8Array,
    )
    expect(uploads).toHaveLength(1)
    expect(uploads[0]?.argv[3]).toBe("tend-upload-bundle")
    expect(uploads[0]?.stdin).toEqual(daemonBundle)
  })

  test("a repeat deployment transfers neither cached artifact", async () => {
    let running = false
    let runtimeReads = 0
    let bundleReads = 0
    const daemonBundle = new TextEncoder().encode("daemon")
    const descriptor = describeLinuxArtifact({
      runtimeArchive: Bun.gzipSync(defaultRuntime),
      runtime: defaultRuntime,
      daemonBundle,
    })
    const generation = deriveArtifactGeneration(
      descriptor.runtime.sha256,
      descriptor.daemonBundle.sha256,
    )
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return running ? result(0, health("0.1.8", generation)) : result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-start") running = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner({
      ...options(fake.connection, async () => new Uint8Array([1])),
      readArtifactDescriptor: async () => descriptor,
      readRuntimeArchive: async () => {
        runtimeReads += 1
        return Bun.gzipSync(new Uint8Array([1]))
      },
      readDaemonBundle: async () => {
        bundleReads += 1
        return daemonBundle
      },
    })

    await provisioner.deploy()
    await provisioner.deploy()

    expect(runtimeReads).toBe(1)
    expect(bundleReads).toBe(1)
    expect(
      fake.calls.filter((call) => call.stdin instanceof Uint8Array),
    ).toHaveLength(2)
  })

  test("a corrupt, symlinked, wrong-owner, or wrong-digest cache entry fails closed", async () => {
    for (const ambiguousArtifact of ["runtime", "bundle"] as const) {
      const fake = fakeConnection((argv) => {
        if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
        if (argv[0] === "uname" && argv[1] === "-m")
          return result(0, "x86_64\n")
        if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
        if (argv[3] === "tend-prepare") return result(0)
        if (argv[0] === "curl") return result(0, health("0.1.6"))
        if (argv[3] === "tend-artifact-state") {
          const isRuntime = argv[5]?.endsWith("/runtime")
          if ((ambiguousArtifact === "runtime") === isRuntime) return result(1)
          return result(0)
        }
        throw new Error(`mutation reached: ${argv.join(" ")}`)
      })
      const provisioner = createRemoteDaemonProvisioner(
        options(fake.connection, async () => new Uint8Array([1])),
      )

      await expect(provisioner.deploy()).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
      const probe = fake.calls.find(
        (call) =>
          call.argv[3] === "tend-artifact-state" &&
          (call.argv[5]?.endsWith("/runtime") ?? false) ===
            (ambiguousArtifact === "runtime"),
      )
      expect(probe?.argv[2]).toContain('[ ! -L "$1" ]')
      expect(probe?.argv[2]).toContain("stat -c %u")
      expect(probe?.argv[2]).toContain("sha256sum")
      expect(fake.calls.some((call) => call.stdin !== undefined)).toBe(false)
      expect(fake.calls.some((call) => call.argv[3] === "tend-retire")).toBe(
        false,
      )
    }
  })

  test("an existing ambiguous socket is never overwritten or signalled", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-prepare") return result(0)
      if (argv[0] === "curl") return result(0, "not Tend")
      throw new Error(`mutating command reached: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryRead = true
        return new Uint8Array([1])
      }),
    )

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(binaryRead).toBe(false)
    expect(fake.forwards).toEqual([])
  })

  test("a non-linux-x64 target is refused before artifact or filesystem work", async () => {
    let binaryRead = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Darwin\n")
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryRead = true
        return new Uint8Array([1])
      }),
    )

    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" does not support Tend\'s Linux/x64 runtime.',
    )
    expect(binaryRead).toBe(false)
    expect(fake.calls).toHaveLength(1)
  })

  test("stop closes deployment admission, aborts one shared deployment, and is memoized", async () => {
    let deploymentStarted!: () => void
    const started = new Promise<void>((resolve) => {
      deploymentStarted = resolve
    })
    const fake = fakeConnection(() => result(0))
    fake.connection.runRemote = async (argv, runOptions) => {
      if (argv[0] !== "uname" || argv[1] !== "-s") {
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      }
      deploymentStarted()
      return new Promise<SshCommandResult>((_resolve, reject) => {
        runOptions?.signal?.addEventListener(
          "abort",
          () => reject(runOptions.signal?.reason),
          { once: true },
        )
      })
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )

    const firstDeployment = provisioner.deploy()
    const secondDeployment = provisioner.deploy()
    expect(secondDeployment).toBe(firstDeployment)
    await started

    const firstStop = provisioner.stop()
    const secondStop = provisioner.stop()
    expect(secondStop).toBe(firstStop)
    await expect(firstDeployment).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await expect(firstStop).resolves.toBeUndefined()
    await expect(provisioner.deploy()).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    expect(fake.forwards).toEqual([])
  })

  test("stopping a completed deployment performs no additional remote work", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health())
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    await provisioner.deploy()
    const callsBeforeStop = fake.calls.length

    const firstStop = provisioner.stop()
    expect(provisioner.stop()).toBe(firstStop)
    await firstStop

    expect(fake.calls).toHaveLength(callsBeforeStop)
    expect(fake.forwards).toHaveLength(1)
  })

  test("stop treats cancellation-only health retirement as expected shutdown", async () => {
    let daemonStarted = false
    let healthEntered!: () => void
    const healthStarted = new Promise<void>((resolve) => {
      healthEntered = resolve
    })
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(7)
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-start") daemonStarted = true
      return result(0)
    })
    const runRemote = fake.connection.runRemote
    fake.connection.runRemote = async (argv, runOptions) => {
      const command = transactionCommandArgv(argv)
      if (daemonStarted && command[0] === "curl") {
        healthEntered()
        return new Promise<SshCommandResult>((_resolve, reject) => {
          runOptions?.signal?.addEventListener(
            "abort",
            () => reject(runOptions.signal?.reason),
            { once: true },
          )
        })
      }
      return runRemote(argv, runOptions)
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy()
    await healthStarted

    const stopping = provisioner.stop()
    await expect(deployment).rejects.toThrow(
      'The machine "brian@dev.internal" is unreachable.',
    )
    await expect(stopping).resolves.toBeUndefined()
    expect(fake.forwards).toEqual([])
  })

  test("stop relinquishes admitted master startup to the connection owner", async () => {
    const fake = fakeConnection(() => result(0))
    let masterEntered!: () => void
    const masterStarted = new Promise<void>((resolve) => {
      masterEntered = resolve
    })
    let finishMaster!: () => void
    fake.connection.ensureMaster = () => {
      masterEntered()
      return new Promise<void>((resolve) => {
        finishMaster = resolve
      })
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await masterStarted

    let stopSettled = false
    const stopping = provisioner.stop().then(() => {
      stopSettled = true
    })
    await Bun.sleep(0)
    const settledBeforeConnectionRelease = stopSettled
    finishMaster()

    expect(settledBeforeConnectionRelease).toBe(true)
    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
    await expect(stopping).resolves.toBeUndefined()
  })

  test("stop relinquishes admitted holder spawn to the connection owner", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      return result(0)
    })
    let spawnEntered!: () => void
    const spawnStarted = new Promise<void>((resolve) => {
      spawnEntered = resolve
    })
    let finishSpawn!: (holder: SshCustodyProcess) => void
    fake.connection.spawnRemote = () => {
      spawnEntered()
      return new Promise<SshCustodyProcess>((resolve) => {
        finishSpawn = resolve
      })
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await spawnStarted

    let stopSettled = false
    const stopping = provisioner.stop().then(() => {
      stopSettled = true
    })
    await Bun.sleep(0)
    const settledBeforeConnectionRelease = stopSettled
    finishSpawn({
      exited: Promise.resolve(0),
      releaseStdin: () => {},
      kill: () => {},
    })

    expect(settledBeforeConnectionRelease).toBe(true)
    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
    await expect(stopping).resolves.toBeUndefined()
  })

  test("a success-first holder spawn keeps exact release custody across stop", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-lock-holder-inspect") {
        return result(0, "missing\n")
      }
      return result(0)
    })
    let spawnEntered!: () => void
    const spawnStarted = new Promise<void>((resolve) => {
      spawnEntered = resolve
    })
    let finishSpawn!: (holder: SshCustodyProcess) => void
    const admittedSpawn = new Promise<SshCustodyProcess>((resolve) => {
      finishSpawn = resolve
    })
    fake.connection.spawnRemote = () => {
      spawnEntered()
      return admittedSpawn
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await spawnStarted

    let holderKilled = false
    let holderExited!: (code: number) => void
    const holder: SshCustodyProcess = {
      exited: new Promise<number>((resolve) => {
        holderExited = resolve
      }),
      releaseStdin: () => {
        holderKilled = true
        holderExited(0)
      },
      kill: () => {
        holderKilled = true
        holderExited(0)
      },
    }
    const stopping = admittedSpawn.then(() => provisioner.stop())
    finishSpawn(holder)

    await expect(stopping).resolves.toBeUndefined()
    expect(holderKilled).toBe(true)
    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
  })

  test("stop relinquishes an admitted forward to the connection owner", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health())
      return result(0)
    })
    let forwardEntered!: () => void
    const forwardStarted = new Promise<void>((resolve) => {
      forwardEntered = resolve
    })
    let failForward!: (error: unknown) => void
    fake.connection.forward = async () => {
      forwardEntered()
      return new Promise<void>((_resolve, reject) => {
        failForward = reject
      })
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().then(
      (channel) => ({ ok: true as const, channel }),
      (error: unknown) => ({ ok: false as const, error }),
    )
    await forwardStarted

    let stopSettled = false
    const stopping = provisioner.stop().then(
      () => {
        stopSettled = true
        return { ok: true as const }
      },
      (error: unknown) => {
        stopSettled = true
        return { ok: false as const, error }
      },
    )
    await Bun.sleep(0)
    const settledBeforeConnectionRelease = stopSettled
    failForward(new Error("late connection-owned forward failure"))

    expect(settledBeforeConnectionRelease).toBe(true)
    expect(await stopping).toEqual({ ok: true })
    const outcome = await deployment
    expect(outcome.ok).toBe(false)
    if (!outcome.ok) {
      expect(outcome.error).toEqual(
        new MachineUnavailable({ machineId: "brian@dev.internal" }),
      )
    }
  })

  test("stop relinquishes an abort-ignoring command and refuses its late success", async () => {
    const fake = fakeConnection(() => result(0))
    let commandEntered!: () => void
    const commandStarted = new Promise<void>((resolve) => {
      commandEntered = resolve
    })
    let finishCommand!: (answer: SshCommandResult) => void
    fake.connection.runRemote = async (argv) => {
      if (argv[0] !== "uname" || argv[1] !== "-s") {
        throw new Error(`unexpected command: ${argv.join(" ")}`)
      }
      commandEntered()
      return new Promise<SshCommandResult>((resolve) => {
        finishCommand = resolve
      })
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await commandStarted

    let stopSettled = false
    const stopping = provisioner.stop().then(() => {
      stopSettled = true
    })
    await Bun.sleep(0)
    expect(stopSettled).toBe(true)
    finishCommand(result(0, "Linux\n"))

    expect(await deployment).toEqual(
      new MachineUnavailable({ machineId: "brian@dev.internal" }),
    )
    await expect(stopping).resolves.toBeUndefined()
  })

  test("a forward failure settled before stop remains primary", async () => {
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") return result(0, health())
      return result(0)
    })
    let forwardEntered!: () => void
    const forwardStarted = new Promise<void>((resolve) => {
      forwardEntered = resolve
    })
    let failForward!: (error: unknown) => void
    const forward = new Promise<void>((_resolve, reject) => {
      failForward = reject
    })
    fake.connection.forward = () => {
      forwardEntered()
      return forward
    }
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => new Uint8Array([1])),
    )
    const deployment = provisioner.deploy().catch((error: unknown) => error)
    await forwardStarted

    const primaryFailure = new Error("primary forward failed")
    failForward(primaryFailure)
    const stopping = provisioner.stop().catch((error: unknown) => error)

    expect(await deployment).toBe(primaryFailure)
    expect(await stopping).toBe(primaryFailure)
  })

  test("concurrent callers share one deployment transaction", async () => {
    let binaryReads = 0
    let started = false
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        return started ? result(0, health()) : result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[3] === "tend-start") started = true
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryReads += 1
        return new Uint8Array([1])
      }),
    )

    const [first, second] = await Promise.all([
      provisioner.deploy(),
      provisioner.deploy(),
    ])
    expect(first).toEqual(second)
    expect(binaryReads).toBe(1)
    expect(fake.forwards).toHaveLength(1)
  })

  test("a later explicit deployment re-probes and restores a daemon that died after the channel was cached", async () => {
    let phase: "healthy" | "missing" | "started" = "healthy"
    let binaryReads = 0
    const fake = fakeConnection((argv) => {
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[0] === "curl") {
        if (phase === "healthy" || phase === "started")
          return result(0, health())
        return result(7)
      }
      if (argv[0] === "test") return result(1)
      if (argv[2]?.includes("nohup")) phase = "started"
      return result(0)
    })
    const provisioner = createRemoteDaemonProvisioner(
      options(fake.connection, async () => {
        binaryReads += 1
        return new Uint8Array([1])
      }),
    )
    await provisioner.deploy()
    phase = "missing"

    await provisioner.deploy()

    expect(binaryReads).toBe(1)
    expect(String(phase)).toBe("started")
  })
})


const phoneEndpointKey: MachineEndpointKey = {
  version: 2,
  machineId: "brian@dev.internal",
  installationId: "a".repeat(26),
  relayKey: await mintRelayKey(crypto.subtle),
}
const phoneEndpointRoute = await routeOfMachineEndpointKey(crypto.subtle, phoneEndpointKey)

const persistentGrantFixture = (initial: "missing" | "matching" | "conflicting", existingPhone = false,
  preCutoverPhone: "none" | "no-ledger" | "awaiting" | "unretirable" = "none") => {
  const grant = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), capabilityDigest: "f".repeat(64) }
  const fingerprint = "e".repeat(32)
  const relayUrl = "wss://relay.example/hosts"
  const endpoint: ManagedPhoneEndpoint = {
    intent: { machineId: grant.machineId, installationId: grant.installationId,
      route: { kind: "recorded", machineRouteId: phoneEndpointRoute, fingerprint } },
    relayUrl, savedFingerprint: fingerprint,
  }
  const awaitingEndpoint: ManagedPhoneEndpoint = {
    intent: { machineId: grant.machineId, installationId: grant.installationId, route: { kind: "awaiting" } },
    relayUrl,
  }
  let selectedEndpoint: ManagedPhoneEndpoint | undefined
  if (existingPhone) selectedEndpoint = endpoint
  if (preCutoverPhone === "awaiting") selectedEndpoint = awaitingEndpoint
  let provedRoute: string | undefined
  let stored = initial === "missing" ? undefined : encodeMachineGrantAuthority({ ...grant,
    capabilityDigest: initial === "conflicting" ? "d".repeat(64) : grant.capabilityDigest })
  let loaded = stored
  let active = true
  let pid = 4242
  let losePublication = false
  let devbox: { descriptor: typeof defaultDescriptor; marker: string; endpointKey: "standing" | "retired" } =
    { descriptor: defaultDescriptor, marker: "missing-v1\n", endpointKey: "standing" }
  const lifecycle: string[] = []
  const fake = fakeConnection((argv, stdin) => {
    if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
    if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
    if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
    if (argv[3] === "tend-phone-recovery-read") return result(0, devbox.marker)
    if (argv[3] === "tend-managed-fresh-intent") return result(0, "missing-v1\n")
    if (argv[0] === "loginctl") return result(0, "yes\n")
    if (argv[3] === "tend-user-service-unit-proof") return result(0, installedUnitAnswer("current"))
    if (argv[3] === "tend-active-generation-proof") return result(0,
      `active-generation-v1\nruntime ${devbox.descriptor.runtime.sha256} ${devbox.descriptor.runtime.bytes}\ndaemon ${devbox.descriptor.daemonBundle.sha256} ${devbox.descriptor.daemonBundle.bytes}\n`)
    if (argv[3] === "tend-persistent-active-custody") return result(0,
      `persistent-active-custody-v1\nactive-runtime ${devbox.descriptor.runtime.sha256} ${devbox.descriptor.runtime.bytes}\nactive-daemon ${devbox.descriptor.daemonBundle.sha256} ${devbox.descriptor.daemonBundle.bytes}\nstart-intent none\nprevious none\n`)
    if (argv[2] === "endpoint-key" && argv.at(-1) === "read") return devbox.endpointKey === "standing" ? result(0, `endpoint-key-v1 ${phoneEndpointRoute}\n`) : result(1)
    if (argv[3] === "tend-recovery-endpoint-key") return result(0, devbox.endpointKey === "standing" ? `endpoint-key-v1 ${phoneEndpointRoute}\n` : "endpoint-key-absent-v1\n")
    if (argv.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) return result(0,
      `UnitFileState=enabled\nLoadState=loaded\nFragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service\nDropInPaths=\nNeedDaemonReload=no\nActiveState=${active ? "active" : "inactive"}\nSubState=${active ? "running" : "dead"}\nMainPID=${active ? pid : 0}\n`)
    if (argv[0] === "curl") return active ? result(0, health()) : result(7)
    if (argv[3] === "tend-maintenance-private-file-state") {
      lifecycle.push("inspect-grant")
      if (stored === undefined) return result(0, "missing-v1\n")
      return stored === encodeMachineGrantAuthority(grant) ? result(0, "matching-v1\n") : result(1)
    }
    if (argv[3] === "tend-maintenance-publish-private" && argv[4]?.endsWith("/machine-grant-authority-v1.json")) {
      expect(active).toBe(false)
      if (stored !== undefined && stored !== stdin) return result(1)
      stored = String(stdin)
      lifecycle.push("publish-grant")
      if (losePublication) { losePublication = false; return result(1) }
      return result(0)
    }
    if (argv[2] === "phone-files") return existingPhone ? result(1) : result(0, "managed-phone-inert-v1\n")
    if (argv[2] === "retire-pre-cutover-phone-files") {
      if (preCutoverPhone === "unretirable") return result(1)
      return preCutoverPhone === "none" ? result(0, "managed-phone-current-v1\n") : result(0, "managed-phone-inert-v1\n")
    }
    if (argv[2] === "existing-phone-route") {
      const expected = JSON.parse(String(stdin)) as { relay: string; route: string }
      provedRoute = expected.route
      if (expected.route !== phoneEndpointRoute || expected.relay !== `${relayUrl}\n` ||
          (argv[5] !== "unrecorded" && argv[5] !== fingerprint)) return result(1)
      lifecycle.push("prove-existing-route")
      return result(0, `existing-phone-route-proved-v1 ${fingerprint}\n`)
    }
    if (argv.includes("systemctl") && argv.includes("stop")) { active = false; lifecycle.push("stop"); return result(0) }
    if (argv.includes("systemctl") && argv.includes("start")) { active = true; pid += 1; loaded = stored; lifecycle.push("start"); return result(0) }
    return result(0)
  }, result(0), () => result(0), () => { lifecycle.push("forward") }, "persistent")
  const provisioner = createRemoteDaemonProvisioner({ ...options(fake.connection, async () => defaultRuntime),
    managedFresh: true, readHomeGrantAuthority: async () => grant,
    readManagedPhoneEndpoint: async () => selectedEndpoint,
    openUpdateHold: async () => { lifecycle.push("hold"); return { alive: () => true,
      commit: async () => {}, close: async () => { lifecycle.push("release-hold") } } },
  })
  return { fake, provisioner, grant, endpoint, endpointKey: () => phoneEndpointKey, provedRoute: () => provedRoute, lifecycle, stored: () => stored, loaded: () => loaded,
    loseNextPublication: () => { losePublication = true },
    changeSavedPin: () => { selectedEndpoint = { ...endpoint, savedFingerprint: "g".repeat(32) } },
    changeInstallation: () => { selectedEndpoint = { ...endpoint, intent: { ...endpoint.intent, installationId: "d".repeat(26) } } },
    standDevbox: (standing: { descriptor: typeof defaultDescriptor; marker: string; endpointKey: "standing" | "retired"; running: boolean; endpoint: ManagedPhoneEndpoint }) => {
      devbox = { descriptor: standing.descriptor, marker: standing.marker, endpointKey: standing.endpointKey }
      active = standing.running
      selectedEndpoint = standing.endpoint
    },
  }
}

test("persistent grant adoption stops the exact held service before staging only the home verifier", async () => {
  const world = persistentGrantFixture("missing")
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(world.stored()).toBe(encodeMachineGrantAuthority(world.grant))
  expect(world.loaded()).toBe(world.stored())
  const before = world.lifecycle.indexOf("publish-grant")
  expect(world.lifecycle.indexOf("hold")).toBeLessThan(before)
  expect(world.lifecycle.indexOf("stop")).toBeLessThan(before)
  expect(world.lifecycle.lastIndexOf("start")).toBeGreaterThan(before)
  expect(world.lifecycle.at(-1)).toBe("forward")
  expect(world.fake.calls.some(call => call.argv.includes("--tend-remote-state-migration-v1"))).toBe(false)
  expect(world.fake.calls.filter(call => call.argv[3] === "tend-maintenance-publish-private").map(call => call.argv[4]))
    .toEqual([devboxUnit("current").daemon.root + "/machine-grant-authority-v1.json"])
  expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "inert", artifactDescriptor: defaultDescriptor })
})

test("a matching persistent grant verifier is freshly proved without restarting or publishing again", async () => {
  const world = persistentGrantFixture("matching")
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(world.lifecycle).toEqual(["inspect-grant", "forward"])
  expect(world.fake.forwards).toHaveLength(1)
  expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "inert" })
  expect(world.lifecycle).toEqual(["inspect-grant", "forward", "inspect-grant"])
})

test("a conflicting persistent grant authority refuses before a service stop or client forward", async () => {
  const world = persistentGrantFixture("conflicting")
  await expect(world.provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(world.fake.forwards).toEqual([])
  expect(world.lifecycle).toEqual(["inspect-grant"])
  expect(world.stored()).toContain("d".repeat(64))
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
})

test("a lost grant publication answer retries the standing authority without reminting or returning the old verifier", async () => {
  const world = persistentGrantFixture("missing")
  world.loseNextPublication()
  await expect(world.provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(world.fake.forwards).toHaveLength(1) // The private update hold, never a returned client.
  expect(world.loaded()).toBeUndefined()
  expect(world.stored()).toBe(encodeMachineGrantAuthority(world.grant))
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(world.loaded()).toBe(world.stored())
  expect(world.lifecycle.filter(event => event === "publish-grant")).toHaveLength(1)
  expect(world.lifecycle.at(-1)).toBe("forward")
})

test("same-route adoption preserves enrolled credential, relay and seal and reproof refuses a changed saved pin", async () => {
  const world = persistentGrantFixture("missing", true)
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(world.lifecycle.indexOf("prove-existing-route")).toBeLessThan(world.lifecycle.indexOf("publish-grant"))
  const prepared = await world.provisioner.prepareManagedPhone()
  expect(prepared.phoneState).toBe("existing")
  expect(prepared.service.daemon.machineEndpoint.credentialPath).toBe(devboxUnit("current").daemon.machineEndpoint.credentialPath)
  expect(world.fake.calls.filter(call => call.argv[3] === "tend-maintenance-publish-private").map(call => call.argv[4]))
    .toEqual([devboxUnit("current").daemon.root + "/machine-grant-authority-v1.json"])
  world.changeSavedPin()
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
})

test("adoption proves the key on disk hashes to the route the Mac recorded", async () => {
  const world = persistentGrantFixture("missing", true)
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "existing" })
  expect(world.provedRoute()).toBe(await routeOfMachineEndpointKey(crypto.subtle, world.endpointKey()))
})

test("a machine with a pre-cutover phone route re-enrolls through SSH activation", async () => {
  for (const ledger of ["no-ledger", "awaiting"] as const) {
    const world = persistentGrantFixture("missing", false, ledger)
    await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
    expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "inert" })
    const phoneOperations = world.fake.calls.map(call => call.argv[2]).filter(operation =>
      operation === "phone-files" || operation === "retire-pre-cutover-phone-files" ||
      operation === "existing-phone-route" || operation === "endpoint-key")
    expect(phoneOperations.slice(0, 2)).toEqual(["retire-pre-cutover-phone-files", "phone-files"])
    expect(phoneOperations).not.toContain("existing-phone-route")
  }
})

test("a lone pre-cutover marker is retired before the phone files are judged", async () => {
  const world = persistentGrantFixture("missing", false, "no-ledger")
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "inert" })
  const phoneOperations = world.fake.calls.map(call => call.argv[2]).filter(operation =>
    operation === "phone-files" || operation === "retire-pre-cutover-phone-files" ||
    operation === "existing-phone-route" || operation === "endpoint-key")
  expect(phoneOperations.slice(0, 2)).toEqual(["retire-pre-cutover-phone-files", "phone-files"])
})

test("a healthy v2 machine is adopted after its retirement answers that it is current", async () => {
  const world = persistentGrantFixture("missing", true)
  await expect(world.provisioner.deploy()).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(await world.provisioner.prepareManagedPhone()).toMatchObject({ phoneState: "existing" })
  expect(world.provedRoute()).toBe(phoneEndpointRoute)
  expect(world.fake.calls.some(call => call.argv[2] === "retire-pre-cutover-phone-files")).toBe(true)
})

test("a pre-cutover retirement that fails stops the deploy instead of judging the phone files around it", async () => {
  const world = persistentGrantFixture("missing", false, "unretirable")
  await expect(world.provisioner.deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(world.fake.calls.map(call => call.argv[2])).not.toContain("phone-files")
})

test("persistent phone preparation refuses before deployment and while deployment is admitted", async () => {
  const world = persistentGrantFixture("matching")
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
  const deploy = world.provisioner.deploy()
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
  await deploy
})


test("grant adoption returns no client while the exact held verifier publication is still unsettled", async () => {
  const world = persistentGrantFixture("missing")
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const run = world.fake.connection.runRemote
  world.fake.connection.runRemote = async (argv, options) => {
    const command = transactionCommandArgv(argv)
    if (command[3] === "tend-maintenance-publish-private" && command[4]?.endsWith("/machine-grant-authority-v1.json")) {
      entered.resolve()
      await release.promise
    }
    return run(argv, options)
  }
  let returned = false
  const deploying = world.provisioner.deploy()
  void deploying.then(() => { returned = true })
  await entered.promise
  expect(returned).toBe(false)
  expect(world.fake.forwards).toHaveLength(1) // Private update hold only.
  expect(world.loaded()).toBeUndefined()
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
  release.resolve()
  await expect(deploying).resolves.toMatchObject({ machineId: world.fake.connection.id })
  expect(world.loaded()).toBe(encodeMachineGrantAuthority(world.grant))
  expect(world.fake.forwards).toHaveLength(2)
})


test("phone preparation refuses an enrolled route issued by a different installation", async () => {
  const world = persistentGrantFixture("matching", true)
  await world.provisioner.deploy()
  world.changeInstallation()
  await expect(world.provisioner.prepareManagedPhone()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(world.lifecycle).not.toContain("prove-existing-route")
})


test("pending recovery acquires canonical exact persistent custody without forwarding or phone mutation", async () => {
  const world = persistentGrantFixture("matching", true)
  const prepared = await world.provisioner.prepareManagedPhoneRecovery()
  expect(prepared.activeIdentity).toEqual({ runtimeDigest: defaultDescriptor.runtime.sha256, runtimeBytes: defaultDescriptor.runtime.bytes,
    bundleDigest: defaultDescriptor.daemonBundle.sha256, bundleBytes: defaultDescriptor.daemonBundle.bytes })
  expect(prepared.marker).toBe("missing")
  expect(prepared.service.owner).toMatchObject({ uid: "1000" })
  expect(world.fake.forwards).toEqual([])
  expect(world.lifecycle).toEqual(["inspect-grant"])
  expect(world.fake.calls.some(call => call.argv[3] === "tend-maintenance-publish-private")).toBe(false)
})

test("pending recovery runs on the generation the devbox has active, whatever build the Mac now desires", async () => {
  const world = persistentGrantFixture("matching")
  const older = describeLinuxArtifact({ runtime: defaultRuntime, runtimeArchive: defaultRuntimeArchive,
    daemonBundle: new TextEncoder().encode("an older daemon bundle") })
  const olderIdentity = { runtimeDigest: older.runtime.sha256, runtimeBytes: older.runtime.bytes,
    bundleDigest: older.daemonBundle.sha256, bundleBytes: older.daemonBundle.bytes }
  const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: world.grant.machineId })
  const marker = createManagedPhoneActivationIntent({ installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
    ownerUid: "1000", endpoint: { machineId: world.grant.machineId, installationId: world.grant.installationId },
    artifactGeneration: deriveArtifactGeneration(older.runtime.sha256, older.daemonBundle.sha256),
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 1 }, relayUrl: "wss://relay.example" })
  world.standDevbox({ descriptor: older, marker: `present-v1\n${marker.text}`, endpointKey: "standing", running: false, endpoint: {
    intent: { machineId: world.grant.machineId, installationId: world.grant.installationId,
      route: { kind: "recorded", machineRouteId: phoneEndpointRoute, phoneActivationPending: true } },
    relayUrl: "wss://relay.example" } })
  const prepared = await world.provisioner.prepareManagedPhoneRecovery()
  expect(prepared.activeIdentity).toEqual(olderIdentity)
  expect(prepared.marker).toBe("present")
  expect(world.lifecycle).not.toContain("stop")
})

test("pending recovery prepares a marker whose failed activation already retired the endpoint key", async () => {
  const world = persistentGrantFixture("matching")
  const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: world.grant.machineId })
  const marker = createManagedPhoneActivationIntent({ installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
    ownerUid: "1000", endpoint: { machineId: world.grant.machineId, installationId: world.grant.installationId },
    artifactGeneration: deriveArtifactGeneration(defaultDescriptor.runtime.sha256, defaultDescriptor.daemonBundle.sha256),
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 1 }, relayUrl: "wss://relay.example" })
  world.standDevbox({ descriptor: defaultDescriptor, marker: `present-v1\n${marker.text}`, endpointKey: "retired", running: true, endpoint: {
    intent: { machineId: world.grant.machineId, installationId: world.grant.installationId,
      route: { kind: "recorded", machineRouteId: phoneEndpointRoute, phoneActivationPending: true } },
    relayUrl: "wss://relay.example" } })
  expect(await world.provisioner.prepareManagedPhoneRecovery()).toMatchObject({ marker: "present" })
  expect(world.lifecycle).not.toContain("stop")
})

test("pending recovery rejects a foreign verifier before returning a preparation capability", async () => {
  const world = persistentGrantFixture("conflicting", true)
  await expect(world.provisioner.prepareManagedPhoneRecovery()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(world.fake.forwards).toEqual([])
  expect(world.lifecycle).not.toContain("stop")
})

type CutoverStep = "move" | "promote" | "intent" | "unit" | "phone-files" | "phone-route" | "authority" | "start"

const cutoverFixture = (phone: "inert" | "existing" | "foreign" | "pending" | "stray" | "pinned-marker", failure?: Readonly<{ at: CutoverStep; as: "refused" | "lost" }>) => {
  const oldDaemonBundle = new TextEncoder().encode("older daemon bundle")
  const phoneProbeBundle = new TextEncoder().encode("export const probe = 1\n")
  const oldDescriptor = describeLinuxArtifact({ runtime: defaultRuntime, runtimeArchive: defaultRuntimeArchive, daemonBundle: oldDaemonBundle })
  const candidateDescriptor = describeLinuxArtifact({ runtime: defaultRuntime, runtimeArchive: defaultRuntimeArchive, daemonBundle: defaultDaemonBundle, phoneProbeBundle })
  const generationOf = (descriptor: typeof oldDescriptor) =>
    deriveArtifactGeneration(descriptor.runtime.sha256, descriptor.daemonBundle.sha256)
  const grant = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), capabilityDigest: "f".repeat(64) }
  const endpoint: ManagedPhoneEndpoint = { intent: { machineId: grant.machineId, installationId: grant.installationId,
    route: { kind: "recorded", machineRouteId: "b".repeat(26), fingerprint: "e".repeat(32) } },
    relayUrl: "wss://relay.example/hosts", savedFingerprint: "e".repeat(32) }
  let pending = failure
  let offline = false
  let previousBuild: string | undefined
  let active: "old" | "candidate" | "missing" = "old"
  let previous = false
  let previousPath = ""
  let startIntent: string | undefined
  let service: "old" | "candidate" | "stopped" = "old"
  let unit: UnitRungName = "before-station-rename-v1"
  let launchedBy: UnitRungName = unit
  let storedGrant: string | undefined
  let stagedProbe = false
  let activeProbe = false
  let candidateStartedWithProbe = false
  const events: string[] = []
  const descriptorOf = () => (active === "candidate" ? candidateDescriptor : oldDescriptor)
  const serviceProof = () => [
    "UnitFileState=enabled", "LoadState=loaded",
    "FragmentPath=/home/brian/.config/systemd/user/dev.michiadas.tend.daemon.service",
    "DropInPaths=", "NeedDaemonReload=no",
    ...(service === "stopped"
      ? ["ActiveState=inactive", "SubState=dead", "MainPID=0"]
      : ["ActiveState=active", "SubState=running", `MainPID=${service === "candidate" ? "4343" : "4242"}`]),
  ].map((line) => `${line}\n`).join("")
  const custodyWire = () =>
    `persistent-active-custody-v1\n` +
    `active-runtime ${descriptorOf().runtime.sha256} ${descriptorOf().runtime.bytes}\n` +
    `active-daemon ${descriptorOf().daemonBundle.sha256} ${descriptorOf().daemonBundle.bytes}\n` +
    `start-intent ${startIntent ?? "none"}\n` +
    (previous
      ? `previous ${previousPath.slice(previousPath.lastIndexOf("/") + 1)}\n` +
        `previous-runtime ${oldDescriptor.runtime.sha256} ${oldDescriptor.runtime.bytes}\n` +
        `previous-daemon ${oldDescriptor.daemonBundle.sha256} ${oldDescriptor.daemonBundle.bytes}\n`
      : "previous none\n")
  const step = (name: CutoverStep, mutate: () => SshCommandResult): SshCommandResult => {
    if (pending?.at === name) {
      const injected = pending
      pending = undefined
      if (injected.as === "refused") return result(1)
      mutate()
      events.push(name)
      offline = true
      throw new Error(`connection lost after ${name}`)
    }
    const answer = mutate()
    events.push(name)
    return answer
  }
  const fake = fakeConnection(
    (argv, stdin) => {
      if (offline) throw new Error("ssh transport is offline")
      if (argv[0] === "uname" && argv[1] === "-s") return result(0, "Linux\n")
      if (argv[0] === "uname" && argv[1] === "-m") return result(0, "x86_64\n")
      if (argv[0] === "id" && argv[1] === "-u") return result(0, "1000\n")
      if (argv[3] === "tend-user-service-runtime" || argv[3] === "tend-user-service-retired-fence" ||
          argv.includes("show-environment")) return result(0)
      if (argv[3] === "tend-user-service-unit-proof") return result(0, installedUnitAnswer(unit))
      if (argv[0] === "loginctl") return result(0, "yes\n")
      if (argv.includes("--property=UnitFileState,LoadState,FragmentPath,DropInPaths,NeedDaemonReload,ActiveState,SubState,MainPID")) {
        return result(0, serviceProof())
      }
      if (argv[3] === "tend-daemon-process-receipt") {
        return service === "stopped" || service !== active || !argv.includes(`--${unitRungNamed(launchedBy).launch}`) ? result(1) : result(0)
      }
      if (argv[3] === "tend-active-generation-proof") {
        return active === "missing" ? result(1) : result(0,
          `active-generation-v1\nruntime ${descriptorOf().runtime.sha256} ${descriptorOf().runtime.bytes}\ndaemon ${descriptorOf().daemonBundle.sha256} ${descriptorOf().daemonBundle.bytes}\n`)
      }
      if (argv[3] === "tend-persistent-active-custody") return active === "missing" ? result(1) : result(0, custodyWire())
      if (argv[0] === "curl") {
        if (service === "stopped") return result(7)
        return result(0, health(
          service === "candidate" ? "0.0.1-alpha.60" : "0.0.1-alpha.59",
          service === "candidate" ? generationOf(candidateDescriptor) : generationOf(oldDescriptor),
        ))
      }
      if (argv[3] === "tend-artifact-state") return result(2)
      if (argv[3] === "tend-maintenance-private-file-state") {
        return result(0, storedGrant === undefined ? "missing-v1\n" : "matching-v1\n")
      }
      if (argv[3] === "tend-maintenance-publish-private" && argv[4]?.endsWith("/phone-probe.mjs")) {
        expect(stdin).toBe(new TextDecoder().decode(phoneProbeBundle))
        if (argv[4].includes("/active.incoming-")) stagedProbe = true
        else if (active === "candidate") activeProbe = true
        events.push("probe")
        return result(0)
      }
      if (argv[3] === "tend-maintenance-publish-private" && argv[4]?.endsWith("/machine-grant-authority-v1.json")) {
        return step("authority", () => {
          expect(service).toBe("stopped")
          storedGrant = String(stdin)
          return result(0)
        })
      }
      if (argv[2] === "retire-pre-cutover-phone-files") return result(0, "managed-phone-current-v1\n")
      if (argv[3] === "tend-previous-build-write") { previousBuild = argv[7]; return result(0, "previous-build-written-v1\n") }
      if (argv[3] === "tend-previous-build-read") return result(0, `previous-build ${previousBuild ?? "none"}\n`)
      if (argv[3] === "tend-previous-build-clear") { previousBuild = undefined; return result(0, "previous-build-cleared-v1\n") }
      if (argv[2] === "phone-files") {
        return step("phone-files", () => phone === "inert" ? result(0, "managed-phone-inert-v1\n") : result(1))
      }
      if (argv[2] === "activation-marker-stands") {
        events.push("phone-marker")
        return phone === "pending" || phone === "pinned-marker" ? result(0, "managed-phone-marker-standing-v1\n") : result(1)
      }
      if (argv[2] === "existing-phone-route") {
        return step("phone-route", () => phone === "existing" ? result(0, `existing-phone-route-proved-v1 ${endpoint.savedFingerprint}\n`) : result(1))
      }
      if (argv[3] === "tend-active-move-previous") {
        return step("move", () => {
          active = "missing"
          previous = true
          previousPath = argv[5]!
          return result(0)
        })
      }
      if (argv[3] === "tend-active-promote") {
        return step("promote", () => {
          active = "candidate"
          activeProbe = stagedProbe
          return result(0)
        })
      }
      if (argv[3] === "tend-active-start-intent-mark") {
        return step("intent", () => {
          startIntent = argv[7]!
          return result(0, "start-intent-v1\n")
        })
      }
      if (argv[3] === "tend-user-service-install") {
        return step("unit", () => {
          unit = rungOfUnitDigest(argv[8])!
          return result(0)
        })
      }
      if (argv[3] === "tend-active-start-intent-clear") {
        startIntent = undefined
        events.push("clear-intent")
        return result(0, "start-intent-cleared-v1\n")
      }
      if (argv[3] === "tend-active-clean-previous") {
        previous = false
        events.push("clean")
        return result(0)
      }
      if (argv[3] === "tend-active-restore") {
        active = "old"
        previous = false
        stagedProbe = false
        activeProbe = false
        events.push("restore")
        return result(0, "restored-v1\n")
      }
      if (argv.includes("systemctl") && argv.includes("stop")) {
        service = "stopped"
        events.push("stop")
        return result(0)
      }
      if (argv.includes("systemctl") && argv.includes("start")) {
        if (active === "missing") return result(1)
        const starting = () => {
          service = active === "candidate" ? "candidate" : "old"
          launchedBy = unit
          if (service === "candidate") candidateStartedWithProbe = activeProbe
          return result(0)
        }
        if (active === "candidate") return step("start", starting)
        starting()
        events.push("start:old")
        return result(0)
      }
      if (argv[3] === "tend-start" || argv[3] === "tend-retire") throw new Error("persistent authority must stay owned by systemd")
      return result(0)
    },
    result(0),
    () => result(0),
    () => {},
    "persistent",
    () => {
      if (active === "missing" && previous) {
        active = "old"
        previous = false
      }
      return result(0, "valid\n")
    },
    () => result(previous ? 2 : 0),
  )
  const createProvisioner = () => createRemoteDaemonProvisioner({
    ...options(fake.connection, async () => defaultRuntime),
    buildId: "0.0.1-alpha.60",
    cutoverFloor: "0.0.1-alpha.59",
    readArtifactDescriptor: async () => candidateDescriptor,
    readRuntimeArchive: async () => defaultRuntimeArchive,
    readDaemonBundle: async () => defaultDaemonBundle,
    readPhoneProbeBundle: async () => phoneProbeBundle,
    readHomeGrantAuthority: async () => grant,
    readManagedPhoneEndpoint: async () => ({
      inert: undefined,
      existing: endpoint,
      foreign: { ...endpoint, intent: { ...endpoint.intent, installationId: "z".repeat(26) } },
      stray: undefined,
      "pinned-marker": endpoint,
      pending: { intent: { machineId: grant.machineId, installationId: grant.installationId,
        route: { kind: "recorded" as const, machineRouteId: "b".repeat(26), phoneActivationPending: true as const } },
        relayUrl: "wss://relay.example/hosts" },
    })[phone],
  })
  return {
    fake,
    events,
    createProvisioner,
    heal: () => { offline = false },
    state: () => ({ active, previous, startIntent: startIntent !== undefined, service, unit, grant: storedGrant !== undefined }),
    candidateStartedWithProbe: () => candidateStartedWithProbe,
  }
}

test("an upgrade under a standing activation marker starts the candidate inert beside the marker's phone files", async () => {
  const fixture = cutoverFixture("pending")
  await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
  expect(fixture.events.filter((event) => event !== "probe")).toEqual(
    ["stop", "move", "promote", "intent", "unit", "phone-files", "phone-marker", "authority", "start", "clean", "clear-intent"])
  expect(fixture.state()).toMatchObject({ active: "candidate", service: "candidate", previous: false, startIntent: false })
})

const causeChain = (error: unknown): string => error instanceof Error
  ? `${error.message} | ${causeChain(error.cause)}${error instanceof AggregateError ? error.errors.map(causeChain).join(" | ") : ""}`
  : ""

test("an upgrade whose phone files stand without a marker or a provable route never starts the candidate and keeps its predecessor", async () => {
  const fixture = cutoverFixture("stray")
  const failure = await fixture.createProvisioner().deploy().then(() => undefined, (error: unknown) => error)
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect(causeChain(failure)).toContain("no exact home authority")
  expect(fixture.events.filter((event) => event !== "probe")).toEqual(
    ["stop", "move", "promote", "intent", "unit", "phone-files", "phone-marker"])
  expect(fixture.state()).toMatchObject({ service: "stopped", previous: true, grant: false })
})

test("an upgrade under a pinned route never takes a standing marker as proof, so the candidate is not started", async () => {
  const fixture = cutoverFixture("pinned-marker")
  await expect(fixture.createProvisioner().deploy()).rejects.toBeInstanceOf(MachineUnavailable)
  expect(fixture.events).not.toContain("phone-marker")
  expect(fixture.events).not.toContain("start")
  expect(fixture.state()).toMatchObject({ service: "stopped", previous: true, grant: false })
})

const settledCutover = { active: "candidate", previous: false, startIntent: false, service: "candidate", unit: "current", grant: true } as const
const upgradeEvents = (phone: "inert" | "existing") =>
  ["stop", "move", "promote", "intent", "unit", "phone-files", ...(phone === "existing" ? ["phone-route"] : []), "authority", "start"]

describe("the persistent cut-over between the stop and the candidate's start", () => {
  test.each(["inert", "existing"] as const)("an upgrade with a %s phone moves, promotes, marks, moves the unit, proves the phone, stages the verifier and starts", async (phone) => {
    const fixture = cutoverFixture(phone)
    const run = fixture.fake.connection.runRemote
    const sentBytes: number[] = []
    const bounds: (readonly string[])[] = []
    fixture.fake.connection.runRemote = (argv, options) => {
      if (isRemoteBatch(transactionCommandArgv(argv))) {
        sentBytes.push(argv.reduce((bytes, word) => bytes + Buffer.byteLength(word) + 3 + 4 * word.split("'").length, 0))
        bounds.push(batchBound(transactionCommandArgv(argv)))
      }
      return run(argv, options)
    }
    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
    expect(fixture.events.filter((event) => event !== "probe")).toEqual([...upgradeEvents(phone), "clean", "clear-intent"])
    expect(sentBytes).toHaveLength(1)
    expect(sentBytes[0]).toBeLessThan(64 * 1024)
    const trips = fixture.fake.trips
    const stop = trips.indexOf("systemctl stop")
    expect(trips.indexOf("probe")).toBeLessThan(stop)
    expect(trips.slice(stop, trips.indexOf("batch") + 1)).toEqual(["systemctl stop", "systemctl show", "batch"])
    expect(fixture.fake.batches.map((steps) => steps.map(tripOf))).toEqual([[
      "tend-previous-build-write", "tend-active-move-previous", "tend-active-promote", "tend-active-start-intent-mark", "tend-user-service-install",
      "retire-pre-cutover-phone-files", "phone-files", ...(phone === "existing" ? ["existing-phone-route"] : ["activation-marker-stands"]), "grant-authority", "systemctl start",
    ]])
    const intentRoot = fixture.fake.batches[0]![3]![4]
    expect(bounds).toEqual([["flock", "-n", "-o", intentRoot, "timeout", "-k", "10", "240"]])
    expect(fixture.events.filter((event) => event === "probe")).toHaveLength(1)
    expect(fixture.candidateStartedWithProbe()).toBe(true)
    expect(fixture.state()).toEqual(settledCutover)
  })

  const rolledBack: readonly CutoverStep[] = ["move", "promote"]
  const cases = [
    ...(["move", "promote", "intent", "unit", "phone-route", "authority", "start"] as const).map((at) => ({ phone: "existing" as const, at })),
    { phone: "inert" as const, at: "phone-files" as const },
  ]

  test.each(cases)("a step refused at $at (phone $phone) keeps the same rollback, and the next deploy settles", async ({ phone, at }) => {
    const fixture = cutoverFixture(phone, { at, as: "refused" })
    const failure = await fixture.createProvisioner().deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    const before = upgradeEvents(phone).slice(0, upgradeEvents(phone).indexOf(at))
    const rollback = rolledBack.includes(at) ? ["stop", "restore", "start:old"] : []
    const markerConsulted = at === "phone-files" ? ["phone-marker"] : []
    expect(fixture.events.filter((event) => event !== "probe")).toEqual([...before, ...markerConsulted, ...rollback])
    expect(fixture.state()).toMatchObject(rollback.length > 0
      ? { active: "old", previous: false, startIntent: false, service: "old", unit: "before-station-rename-v1", grant: false }
      : { service: "stopped", previous: true, startIntent: before.includes("intent") })

    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
    expect(fixture.state()).toEqual(settledCutover)
  })

  test.each([
    { when: "before any step ran", runs: false, events: ["stop", "stop", "restore", "start:old"] },
    { when: "after every step ran", runs: true, events: [...upgradeEvents("existing")] },
  ])("a cut-over whose answer is lost $when rolls back only while the machine shows no start intent", async ({ runs, events }) => {
    const fixture = cutoverFixture("existing")
    const run = fixture.fake.connection.runRemote
    let lose = true
    fixture.fake.connection.runRemote = async (argv, options) => {
      if (!lose || !isRemoteBatch(transactionCommandArgv(argv))) return run(argv, options)
      lose = false
      if (runs) await run(argv, options)
      throw new Error("the answer was lost")
    }
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    expect(fixture.events.filter((event) => event !== "probe")).toEqual([...events])
    const trips = fixture.fake.trips
    const wait = trips.indexOf("flock")
    expect(wait).toBeGreaterThan(trips.indexOf("systemctl stop"))
    expect(trips[wait + 1]).toBe("tend-persistent-active-custody")
    expect(fixture.state()).toMatchObject(runs
      ? { active: "candidate", startIntent: true, service: "candidate", unit: "current", grant: true }
      : { active: "old", startIntent: false, service: "old", unit: "before-station-rename-v1", grant: false })

    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
    expect(fixture.state()).toEqual(settledCutover)
  })

  test("a lost answer whose batch cannot be proved to have exited rolls nothing back, and the next deploy settles", async () => {
    const fixture = cutoverFixture("existing")
    const run = fixture.fake.connection.runRemote
    let lose = true
    fixture.fake.connection.runRemote = async (argv, options) => {
      const command = transactionCommandArgv(argv)
      if (!lose) return run(argv, options)
      if (isRemoteBatch(command)) throw new Error("the answer was lost")
      if (command[0] === "flock") return result(1)
      return run(argv, options)
    }
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    lose = false
    expect(fixture.events.filter((event) => event !== "probe")).toEqual(["stop"])
    expect(fixture.state()).toMatchObject({ active: "old", startIntent: false, service: "stopped" })

    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
    expect(fixture.state()).toEqual(settledCutover)
  })

  test("a refused step names itself and its exit in the refusal", async () => {
    const fixture = cutoverFixture("existing", { at: "intent", as: "refused" })
    const failure = await fixture.createProvisioner().deploy().then(() => undefined, (error: unknown) => error)
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect(String((failure as Error).cause)).toContain('The cut-over step "intent" exited 1.')
  })

  test("a phone enrollment naming another installation refuses before the stop", async () => {
    const fixture = cutoverFixture("foreign")
    await expect(fixture.createProvisioner().deploy()).rejects.toBeInstanceOf(MachineUnavailable)
    expect(fixture.events.filter((event) => event !== "probe")).toEqual([])
    expect(fixture.fake.trips).not.toContain("batch")
    expect(fixture.state()).toMatchObject({ active: "old", service: "old", startIntent: false })
  })

  test.each(cases)("a link lost after $at (phone $phone) rolls nothing back over the lost link, and the next deploy settles", async ({ phone, at }) => {
    const fixture = cutoverFixture(phone, { at, as: "lost" })
    await expect(fixture.createProvisioner().deploy()).rejects.toThrow()
    const through = upgradeEvents(phone).slice(0, upgradeEvents(phone).indexOf(at) + 1)
    expect(fixture.events.filter((event) => event !== "probe")).toEqual(through)

    fixture.heal()
    await expect(fixture.createProvisioner().deploy()).resolves.toBeDefined()
    expect(fixture.state()).toEqual(settledCutover)
  })
})

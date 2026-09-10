/** Production SSH adapter for the explicit D037 maintenance bootstrap. */

import { readFile } from "node:fs/promises"
import { createDaemonRuntime } from "../runtime/daemon-runtime"

import {
  decodeLinuxArtifactDescriptor,
  deriveArtifactGeneration,
  type LinuxArtifactDescriptor,
} from "./artifact-generation"
import {
  encodeGatewayDocument,
  gatewayDocumentAt,
} from "../phone/phone-gateway"
import {
  enrollMachineEndpoint,
  machineEnrollmentUrl,
} from "./machine-enrollment-client"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import {
  openMachineEndpointLedger,
  type MachineEndpointIntent,
} from "./machine-endpoint-ledger"
import { createRemoteDaemonProvisioner } from "./machine-provisioner"
import {
  createBunSshProcessRunner,
  createSshConnectionPool,
  type SshCommandResult,
  type SshConnection,
} from "./machine-ssh"
import { provePersistentRemoteDaemonAdoption } from "./persistent-remote-daemon-adoption"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { runRemoteMaintenanceCutover } from "./remote-maintenance-cutover"
import {
  preparePersistentRemoteRootCommand,
  publishPersistentActiveCommand,
  publishPrivateRemoteFileCommand,
  stopLegacyRemoteDaemonCommand,
  withPersistentRemoteGate,
} from "./remote-maintenance-commands"
import {
  decodeRemoteStateAuthorityProbe,
  remoteStateAuthorityProbeCommand,
} from "./remote-state-authority"
import { REMOTE_STATE_MIGRATION_MODE_FLAG } from "./remote-state-migration-entry"
import {
  createRemoteUserServicePlan,
  proveRemoteUserServicePrerequisites,
  remoteUserServiceInstallCommand,
  type RemoteUserServicePlan,
} from "./remote-user-service"
import { relayUrlForStateDirectory } from "../phone/relay-url"
import {
  TEND_BUILD_ID,
  isRecord,
  type ArtifactGeneration,
} from "../../../../packages/protocol/src/wire-vocabulary"

export type RemoteMaintenanceArtifactPaths = Readonly<{
  descriptor: string
  runtimeArchive: string
  daemonBundle: string
}>

type RemoteAccount = Readonly<{
  uid: string
  user: string
  home: string
}>

const token = (): string => crypto.randomUUID().replaceAll("-", "")

const exactLine = (result: SshCommandResult, pattern: RegExp): string | undefined =>
  result.exitCode === 0 && pattern.test(result.stdout)
    ? result.stdout.slice(0, -1)
    : undefined

const requireSuccess = async (
  connection: SshConnection,
  argv: readonly string[],
  stdin?: string,
): Promise<void> => {
  const result = await connection.runRemote(
    argv,
    stdin === undefined ? undefined : { stdin },
  )
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim()
    throw new Error(
      detail.length === 0
        ? "The remote maintenance command was refused."
        : `The remote maintenance command was refused: ${detail}`,
    )
  }
}

const remoteAccount = async (
  connection: SshConnection,
): Promise<RemoteAccount> => {
  const uidResult = await connection.runRemote(["id", "-u"])
  const uid = exactLine(uidResult, /^(0|[1-9][0-9]{0,9})\n$/)
  if (uid === undefined) throw new Error("The devbox user id was refused.")
  const passwd = await connection.runRemote([
    "/bin/sh",
    "-c",
    'set -eu; command -v getent >/dev/null; exec getent passwd "$1"',
    "tend-maintenance-passwd",
    uid,
  ])
  if (passwd.exitCode !== 0 || !passwd.stdout.endsWith("\n")) {
    throw new Error("The devbox login account was refused.")
  }
  const fields = passwd.stdout.slice(0, -1).split(":")
  const [user, , recordUid, , , home] = fields
  if (
    fields.length !== 7 ||
    recordUid !== uid ||
    user === undefined ||
    !/^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/.test(user) ||
    home === undefined ||
    !/^\/[A-Za-z0-9_./-]{1,1023}$/.test(home)
  ) {
    throw new Error("The devbox login account was refused.")
  }
  return { uid, user, home }
}

const loadArtifacts = async (
  paths: RemoteMaintenanceArtifactPaths,
): Promise<Readonly<{
  descriptor: LinuxArtifactDescriptor
  runtimeArchive: Uint8Array<ArrayBuffer>
  daemonBundle: Uint8Array<ArrayBuffer>
}>> => {
  const [descriptorBytes, runtimeArchive, daemonBundle] = await Promise.all([
    readFile(paths.descriptor),
    readFile(paths.runtimeArchive),
    readFile(paths.daemonBundle),
  ])
  const descriptor = decodeLinuxArtifactDescriptor(descriptorBytes)
  if (descriptor === undefined) {
    throw new Error("Build Tend's Linux sidecar artifacts before bootstrapping.")
  }
  return {
    descriptor,
    runtimeArchive: new Uint8Array(runtimeArchive),
    daemonBundle: new Uint8Array(daemonBundle),
  }
}

const secureRelayUrl = (value: string): string => {
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error("The maintenance relay URL is invalid.")
  }
  const loopback =
    url.hostname === "127.0.0.1" ||
    url.hostname === "localhost" ||
    url.hostname === "[::1]"
  if (url.protocol !== "wss:" && !(url.protocol === "ws:" && loopback)) {
    throw new Error("The maintenance relay must use TLS unless it is loopback.")
  }
  return url.toString()
}

const machineBaseUrl = (
  relayUrl: string,
  intent: MachineEndpointIntent,
): string => {
  const url = new URL(machineEnrollmentUrl(relayUrl))
  url.pathname = `/i/${intent.installationId}/m/${intent.machineRouteId}/`
  return url.toString()
}

const proveAdoptionEventually = async (input: {
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  readonly descriptor: LinuxArtifactDescriptor
  readonly generation: ArtifactGeneration
  readonly sleep: (milliseconds: number) => Promise<void>
}): Promise<void> => {
  let failure: unknown
  for (let attempt = 0; attempt < 30; attempt += 1) {
    try {
      await provePersistentRemoteDaemonAdoption(
        {
          service: input.service,
          expectedActiveIdentity: {
            runtimeDigest: input.descriptor.runtime.sha256,
            runtimeBytes: input.descriptor.runtime.bytes,
            bundleDigest: input.descriptor.daemonBundle.sha256,
            bundleBytes: input.descriptor.daemonBundle.bytes,
          },
          expectedHealth: {
            buildId: TEND_BUILD_ID,
            generation: input.generation,
          },
        },
        (argv) => input.connection.runRemote(argv),
      )
      return
    } catch (error) {
      failure = error
      await input.sleep(500)
    }
  }
  throw failure ?? new Error("The persistent Tend service did not become ready.")
}

export const probePhoneEndpoint = async (input: {
  readonly baseUrl: string
  readonly expectedGeneration: string
  readonly fetch: typeof globalThis.fetch
  readonly sleep: (milliseconds: number) => Promise<void>
}): Promise<void> => {
  /* Restoring context processes can delay the first machine uplink even after
     the local daemon is healthy. Keep every route assertion strict, but allow
     the same three-minute startup envelope as the user-facing reconnect. */
  for (let attempt = 0; attempt < 720; attempt += 1) {
    const sameOrigin = { "sec-fetch-site": "same-origin" }
    const health = await input.fetch(`${input.baseUrl}v1/health`, {
      headers: sameOrigin,
    }).catch(() => undefined)
    if (health?.ok) {
      const value = await health.json().catch(() => undefined)
      const nonce = await input.fetch(`${input.baseUrl}v1/session/nonce`, {
        headers: sameOrigin,
      }).catch(() => undefined)
      const board = await input.fetch(`${input.baseUrl}v1/board/stream`, {
        headers: sameOrigin,
      }).catch(() => undefined)
      const boardBody = await board?.json().catch(() => undefined)
      const pair = await input.fetch(`${input.baseUrl}v1/pair`, {
        method: "POST",
        headers: { ...sameOrigin, "content-type": "application/json" },
        body: "{}",
      }).catch(() => undefined)
      const app = await input.fetch(input.baseUrl, {
        headers: { accept: "text/html" },
      }).catch(() => undefined)
      if (
        isRecord(value) &&
        value.status === "ready" &&
        value.gateway === true &&
        value.buildId === TEND_BUILD_ID &&
        value.artifactGeneration === input.expectedGeneration &&
        nonce?.status === 200 &&
        board?.status === 401 &&
        isRecord(boardBody) &&
        isRecord(boardBody.error) &&
        boardBody.error.code === "device-unpaired" &&
        pair?.status === 404 &&
        app?.status === 200 &&
        (app.headers.get("content-type") ?? "").startsWith("text/html")
      ) {
        await app.body?.cancel().catch(() => undefined)
        return
      }
      await app?.body?.cancel().catch(() => undefined)
    }
    await input.sleep(250)
  }
  throw new Error("The devbox phone endpoint did not become ready.")
}

export const bootstrapRemoteOverSsh = async (options: {
  readonly host: string
  readonly macStateDirectory: string
  readonly artifacts: RemoteMaintenanceArtifactPaths
  readonly proveMacClientClosed: (input: {
    readonly allowedControlPath: string
  }) => Promise<void>
  readonly relayUrl?: string
  readonly fetch?: typeof globalThis.fetch
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly report?: (message: string) => void
}): Promise<Readonly<{
  status: "ready"
  machineId: string
  url: string
}>> => {
  const artifacts = await loadArtifacts(options.artifacts)
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  let provisioner: ReturnType<typeof createRemoteDaemonProvisioner> | undefined
  const pool = createSshConnectionPool({
    scope,
    runner: createBunSshProcessRunner(),
    beforeStop: async () => {
      await provisioner?.stop().catch((error: unknown) =>
        report(`The remote provisioner did not stop cleanly: ${error instanceof Error ? error.message : String(error)}`))
    },
  })
  scope.own(() => pool.stop())
  const sleep = options.sleep ?? Bun.sleep
  const report = options.report ?? (() => {})
  const fetch = options.fetch ?? globalThis.fetch
  const localSocketPath = `/tmp/tend-bootstrap-${process.pid}-${token().slice(0, 8)}.sock`

  try {
    const connection = await pool.connection(options.host)
    await connection.ensureMaster()
    const account = await remoteAccount(connection)
    const legacy = createRemoteDaemonPlan({
      remoteUid: account.uid,
      machineId: connection.id,
    })
    const service = createRemoteUserServicePlan({
      remoteUid: account.uid,
      remoteHome: account.home,
      machineId: connection.id,
    })
    const observed = await connection.runRemote(
      remoteStateAuthorityProbeCommand({
        remoteUid: account.uid,
        legacyStateDirectory: legacy.stateDirectory,
        persistentStateDirectory: service.daemon.stateDirectory,
      }),
    )
    const authority = decodeRemoteStateAuthorityProbe(
      observed.exitCode,
      observed.stdout,
    )
    if (authority === undefined || authority === "fresh") {
      throw new Error("The devbox does not have an adoptable Tend installation.")
    }
    const linger = await connection.runRemote(service.preflight.linger)
    if (linger.exitCode !== 0 || linger.stdout !== "yes\n") {
      throw new Error(
        `Before rerunning, execute on the devbox: sudo loginctl enable-linger ${account.user}`,
      )
    }
    const manager = await connection.runRemote(service.preflight.manager)
    if (manager.exitCode !== 0) {
      throw new Error("The devbox systemd user manager is unavailable.")
    }
    const gateway = await gatewayDocumentAt(options.macStateDirectory).load()
    const home = gateway.home
    if (
      gateway.enabled !== true ||
      home === undefined ||
      gateway.devices.length === 0
    ) {
      throw new Error("This Mac has no paired Tend phone identity.")
    }
    const machineGateway = {
      enabled: true,
      port: gateway.port,
      devices: gateway.devices,
    } as const
    const relayUrl = secureRelayUrl(
      options.relayUrl ??
        (await relayUrlForStateDirectory(options.macStateDirectory)),
    )
    const managerRelay = manager.stdout
      .split("\n")
      .find((line) => line.startsWith("TEND_RELAY_URL="))
      ?.slice("TEND_RELAY_URL=".length)
    if (
      managerRelay !== undefined &&
      secureRelayUrl(managerRelay) !== relayUrl
    ) {
      throw new Error(
        "The devbox systemd manager has a conflicting TEND_RELAY_URL.",
      )
    }
    const ledger = await openMachineEndpointLedger({
      stateDirectory: options.macStateDirectory,
      installationId: home.id,
    })
    let intent = await ledger.ensure(connection.id)
    report(`preflight: ${connection.id} (${authority})`)

    const migrationRuntime: RemoteDaemonPlan =
      authority === "persistent" ? service.daemon : legacy
    const generation = deriveArtifactGeneration(
      artifacts.descriptor.runtime.sha256,
      artifacts.descriptor.daemonBundle.sha256,
    )
    const url = machineBaseUrl(relayUrl, intent)
    await runRemoteMaintenanceCutover({
      authority,
      enrolled: intent.enrolled,
      convergeLegacy: async () => {
        provisioner = createRemoteDaemonProvisioner({
          scope,
          connection,
          buildId: TEND_BUILD_ID,
          bunVersion: Bun.version,
          localSocketPath,
          readArtifactDescriptor: async () => artifacts.descriptor,
          readRuntimeArchive: async () => artifacts.runtimeArchive,
          readDaemonBundle: async () => artifacts.daemonBundle,
        })
        await provisioner.deploy()
        report("legacy daemon: current and healthy")
      },
      enroll: async () => {
        await enrollMachineEndpoint({
          relayUrl,
          home: { ...home, generation: 0 },
          intent,
          fetch,
        })
        intent = await ledger.confirmEnrollment(intent)
        report(`relay endpoint: enrolled (${intent.machineRouteId})`)
      },
      prepareCandidate: async () => {
        await requireSuccess(
          connection,
          preparePersistentRemoteRootCommand({
            daemon: service.daemon,
            ownerUid: account.uid,
          }),
        )
        await requireSuccess(
          connection,
          publishPersistentActiveCommand({
            source: legacy,
            target: service.daemon,
            ownerUid: account.uid,
            descriptor: artifacts.descriptor,
            token: token(),
          }),
        )
        await requireSuccess(
          connection,
          remoteUserServiceInstallCommand(service, token()),
          service.service.unitText,
        )
        await requireSuccess(connection, service.lifecycle.daemonReload)
        await requireSuccess(connection, service.lifecycle.enable)
        await proveRemoteUserServicePrerequisites(service, (argv) =>
          connection.runRemote(argv),
        )
        report("persistent candidate: artifacts and inert service prepared")
      },
      proveMacClientClosed: async () => {
        await options.proveMacClientClosed({
          allowedControlPath: connection.controlPath,
        })
        report("maintenance boundary: Mac Tend client is closed")
      },
      releaseLegacyConvergence: async () => {
        if (provisioner === undefined) return
        await provisioner.stop()
        provisioner = undefined
      },
      stopLegacy: async () => {
        await requireSuccess(
          connection,
          stopLegacyRemoteDaemonCommand({
            daemon: legacy,
            ownerUid: account.uid,
          }),
        )
        report("legacy daemon: stopped; source ready for durable migration")
      },
      restoreLegacy: async () => {
        /* Availability is whatever the provisioner converges: a fresh
           deployment restarts the daemon from the carried artifacts and
           proves its health, exactly as the first run did. Before the
           migration published, the authority probe still says legacy and
           the legacy daemon comes back on its own state; once the persistent
           state directory stands, the probe says persistent and the
           provisioner starts that service instead — the legacy state is
           stale by then, and a second legacy writer would lose its writes
           at the adoption the rerun performs. */
        const restorer = createRemoteDaemonProvisioner({
          scope,
          connection,
          buildId: TEND_BUILD_ID,
          bunVersion: Bun.version,
          localSocketPath,
          readArtifactDescriptor: async () => artifacts.descriptor,
          readRuntimeArchive: async () => artifacts.runtimeArchive,
          readDaemonBundle: async () => artifacts.daemonBundle,
        })
        try {
          await restorer.deploy()
        } finally {
          await restorer.stop()
        }
        report(
          "remote daemon: restored after the cutover failed (the authority the machine now holds)",
        )
      },
      migrate: async () => {
        const migration = await connection.runRemote(
          withPersistentRemoteGate({
            daemon: service.daemon,
            ownerUid: account.uid,
            argv: [
              migrationRuntime.active.runtimePath,
              migrationRuntime.active.bundlePath,
              REMOTE_STATE_MIGRATION_MODE_FLAG,
              account.uid,
              legacy.stateDirectory,
              service.daemon.stateDirectory,
              token(),
            ],
          }),
        )
        const outcome = /^tend-remote-state-migration-v1 (published|adopted)\n$/.exec(
          migration.stdout,
        )?.[1]
        if (
          migration.exitCode !== 0 ||
          (outcome !== "published" && outcome !== "adopted")
        ) {
          throw new Error("The remote state migration was refused.")
        }
        report(migration.stdout.trim())
        return outcome
      },
      publishGateway: async () => {
        const publication = publishPrivateRemoteFileCommand({
          path: `${service.daemon.stateDirectory}/gateway.json`,
          ownerUid: account.uid,
          contents: encodeGatewayDocument(machineGateway),
          token: token(),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
      },
      publishRelay: async () => {
        const publication = publishPrivateRemoteFileCommand({
          path: `${service.daemon.stateDirectory}/relay.url`,
          ownerUid: account.uid,
          contents: `${relayUrl}\n`,
          token: token(),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
      },
      publishCredential: async () => {
        const publication = publishPrivateRemoteFileCommand({
          path: service.daemon.machineEndpoint.credentialPath,
          ownerUid: account.uid,
          contents: encodeMachineEndpointCredential(intent),
          token: token(),
        })
        await requireSuccess(connection, publication.argv, publication.stdin)
        report(
          "persistent state: paired phones, relay, and machine credential installed",
        )
      },
      restart: async () => {
        await requireSuccess(connection, service.lifecycle.restart)
      },
      proveReady: async () => {
        await proveAdoptionEventually({
          connection,
          service,
          descriptor: artifacts.descriptor,
          generation,
          sleep,
        })
        await probePhoneEndpoint({
          baseUrl: url,
          expectedGeneration: generation,
          fetch,
          sleep,
        })
      },
    })
    report("phone endpoint: app, session door, and daemon route are ready")
    return { status: "ready", machineId: connection.id, url }
  } finally {
    await runtime.dispose()
  }
}

import { daemonLog } from "../runtime/daemon-log"
import { dialWebSocket } from "../phone/relay-link"
import { realClock } from "../runtime/timers"
/** One bounded, phone-only machine-route probe. This module never imports
 * station hosting, state writers, session hosts, or boot revival. Its paired
 * wire answers no daemon procedure: the transient proves the sealed carrier
 * and the unpaired boundary, then the home must commit the pin before the
 * normal persistent daemon may expose the real API. */

import { isDaemonInstanceId } from "../../../../packages/protocol/src/daemon-identity"
import { isRecord, TEND_BUILD_ID, WIRE_PROTOCOL_VERSION } from "../../../../packages/protocol/src/wire-vocabulary"
import type { ArmRoutes } from "../phone/phone-gateway"
import { dirname } from "node:path"
import { chmod, lstat, unlink } from "node:fs/promises"
import { Effect } from "effect"
import { managedPhoneActivationIntentPath } from "./managed-phone-activation-intent"
import { isRemoteMachineId } from "./machine-id"
import type { MachineEndpointKey } from "./machine-endpoint-key"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { authorizeManagedPhoneTransientProbe } from "./managed-phone-transient-probe"
import type { DaemonRuntime } from "../runtime/daemon-runtime"
import { createPhoneGateway, gatewayDocumentAt } from "../phone/phone-gateway"
import { openMachineEndpoint, MACHINE_SEAL_BINDING_PATH, decodeMachineSealBindingRequest } from "./machine-endpoint"
import type { RemoteUserServicePlan } from "./remote-user-service"

const GENERATION = /^[0-9a-f]{64}$/
const refused = (): Error => new Error("The managed machine phone-only probe was refused.")

const sameEndpointPublicKey = (left: MachineEndpointKey, right: MachineEndpointKey): boolean =>
  left.relayKey.publicJwk.x === right.relayKey.publicJwk.x &&
  left.relayKey.publicJwk.y === right.relayKey.publicJwk.y

/** The packaged `phone-probe.mjs` accepts no hosting, state-override, or
 * normal-daemon options. The process-only digest pair is absent from the
 * persistent unit and checked again against standing private bytes. */
export const parsePhoneOnlyProbeArguments = (
  argv: readonly string[],
  environment: Readonly<Record<string, string | undefined>>,
  getUid: () => number | undefined = () => process.getuid?.(),
) => {
  if (argv.length !== 10 || argv[0] !== "--state-directory" || argv[2] !== "--machine-id" ||
      argv[4] !== "--activation-intent-path" || argv[6] !== "--control-socket-path" ||
      argv[8] !== "--maximum-seconds") throw refused()
  const stateDirectory = argv[1]!, machineId = argv[3]!, markerPath = argv[5]!
  const controlSocketPath = argv[7]!, maximumText = argv[9]!
  const uid = getUid()
  if (uid === undefined || !Number.isSafeInteger(uid) || uid < 0 ||
      !isRemoteMachineId(machineId) || !stateDirectory.startsWith("/") ||
      !/^(0|[1-9][0-9]?)$/.test(maximumText)) throw refused()
  const maximumSeconds = Number(maximumText)
  if (maximumSeconds < 10 || maximumSeconds > 60) throw refused()
  const markerDigest = environment.TEND_MACHINE_PHONE_PROBE_INTENT_SHA256
  const probeArtifactDigest = environment.TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256
  if (typeof markerDigest !== "string" || !GENERATION.test(markerDigest) ||
      typeof probeArtifactDigest !== "string" || !GENERATION.test(probeArtifactDigest)) throw refused()
  let service: ReturnType<typeof createRemoteUserServicePlan>
  try {
    const remoteHome = dirname(dirname(dirname(dirname(stateDirectory))))
    service = createRemoteUserServicePlan({ remoteUid: String(uid), remoteHome, machineId })
  } catch { throw refused() }
  const controlPrefix = `${service.daemon.runtimeDirectory}/phone-probe-`
  if (service.daemon.stateDirectory !== stateDirectory ||
      markerPath !== managedPhoneActivationIntentPath(stateDirectory) ||
      !controlSocketPath.startsWith(controlPrefix) ||
      !/^[0-9a-f]{32}[.]sock$/.test(controlSocketPath.slice(controlPrefix.length)) ||
      controlSocketPath === service.daemon.socket.path) throw refused()
  return { service, stateDirectory, machineId, controlSocketPath, maximumSeconds,
    markerDigest, probeArtifactDigest,
    probeArtifactPath: `${service.daemon.active.directory}/phone-probe.mjs` }
}

export type InertDaemonHealth = Readonly<{
  protocolVersion: typeof WIRE_PROTOCOL_VERSION
  daemonInstanceId: string
  buildId: string
  artifactGeneration: string
  status: "ready"
}>

/** The persistent daemon must be the exact current artifact and have no
 * gateway of its own. Its Unix socket is read only for this small health
 * fact, never used to forward a paired phone request as the socket's user. */
export const probeHealthFromInertDaemon = async (input: {
  readonly socketPath: string
  readonly expectedGeneration: string
  readonly fetchHealth?: () => Promise<Response>
}): Promise<InertDaemonHealth> => {
  if (!input.socketPath.startsWith("/") || !GENERATION.test(input.expectedGeneration)) throw refused()
  const response = await (input.fetchHealth ?? (() => fetch("http://tend.local/v1/health", {
    unix: input.socketPath, signal: AbortSignal.timeout(5_000),
  })))().catch(() => { throw refused() })
  if (response.status !== 200) throw refused()
  const reader = response.body?.getReader()
  if (reader === undefined) throw refused()
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 2_048) throw refused()
      chunks.push(value)
    }
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
  let value: unknown
  try { value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, length))) }
  catch { throw refused() }
  if (!isRecord(value) || value.gateway !== undefined ||
      value.protocolVersion !== WIRE_PROTOCOL_VERSION || value.status !== "ready" ||
      value.buildId !== TEND_BUILD_ID || value.artifactGeneration !== input.expectedGeneration ||
      !isDaemonInstanceId(value.daemonInstanceId)) throw refused()
  return { protocolVersion: WIRE_PROTOCOL_VERSION, status: "ready", daemonInstanceId: value.daemonInstanceId,
    buildId: TEND_BUILD_ID, artifactGeneration: input.expectedGeneration }
}

/** The route proof can read health and see the gateway's 401 for an unpaired
 * board stream. A paired phone gets no user-scope Unix socket fallback. */
export const phoneOnlyProbeRoutes = (health: InertDaemonHealth): ArmRoutes => ({
  health: () => Response.json({ ...health, gateway: true }, { headers: { "cache-control": "no-store" } }),
  wire: async () => new Response(null, { status: 503, headers: { "cache-control": "no-store" } }),
})

export type PhoneOnlyProbeInput = Readonly<{
  runtime: DaemonRuntime
  service: RemoteUserServicePlan
  stateDirectory: string
  machineId: string
  markerDigest: string
  probeArtifactPath: string
  probeArtifactDigest: string
  controlSocketPath: string
  maximumSeconds: number
  subtle: SubtleCrypto
}>

/** The process has one small private control socket in addition to its
 * outbound sealed machine link. It never binds the ordinary daemon socket,
 * reads it only for bounded health, and grants a paired phone no daemon wire
 * call. Its runtime has no station/session/boot-revive owner. */
export const openPhoneOnlyProbe = async (
  input: PhoneOnlyProbeInput,
  dependencies: Readonly<{
    openEndpoint?: typeof openMachineEndpoint
  }> = {},
): Promise<Readonly<{ stop(): Promise<void>; expired: Promise<void> }>> => {
  const { service } = input
  const prefix = `${service.daemon.runtimeDirectory}/phone-probe-`
  if (input.stateDirectory !== service.daemon.stateDirectory ||
      input.controlSocketPath === service.daemon.socket.path ||
      !input.controlSocketPath.startsWith(prefix) ||
      !/^[0-9a-f]{32}[.]sock$/.test(input.controlSocketPath.slice(prefix.length)) ||
      !Number.isInteger(input.maximumSeconds) || input.maximumSeconds < 10 || input.maximumSeconds > 60) throw refused()
  const authorization = await authorizeManagedPhoneTransientProbe(input)
  const health = await probeHealthFromInertDaemon({ socketPath: service.daemon.socket.path,
    expectedGeneration: authorization.intent.artifactGeneration })
  const uid = process.getuid?.()
  let runtimeDirectory: Awaited<ReturnType<typeof lstat>>
  try { runtimeDirectory = await lstat(service.daemon.runtimeDirectory) } catch { throw refused() }
  if (uid === undefined || !runtimeDirectory.isDirectory() || runtimeDirectory.isSymbolicLink() ||
      runtimeDirectory.uid !== uid || (runtimeDirectory.mode & 0o777) !== 0o700) throw refused()
  try { await lstat(input.controlSocketPath); throw refused() }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw refused() }
  const runtime = input.runtime
  const expired = Promise.withResolvers<void>()
  try {
    const scope = runtime.scope("services")
    const gateway = await createPhoneGateway({
      now: realClock.now, timers: realClock, random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),
      subtle: input.subtle,
      scope, lan: "off", placement: "relay-only", document: gatewayDocumentAt(input.stateDirectory),
      machineRoute: authorization.route,
    })
    runtime.own(() => gateway.stop())
    await gateway.open(phoneOnlyProbeRoutes(health))
    const fingerprint = gateway.status().fingerprint
    if (gateway.status().enabled !== true || fingerprint === null) throw refused()
    // A grant, carrier, or marker changed while the gateway prepared its
    // private seal: never open the outward link on that stale observation.
    const repeated = await authorizeManagedPhoneTransientProbe(input)
    if (!sameEndpointPublicKey(repeated.key, authorization.key) ||
        repeated.sealFingerprint !== fingerprint) throw refused()
    const endpoint = await (dependencies.openEndpoint ?? openMachineEndpoint)({
      clock: realClock,
      scope,
      relayUrl: authorization.intent.relay.trimEnd(), dial: dialWebSocket, log: daemonLog, answer: gateway.answerFromAway,
      openSealedPipe: gateway.openSealedPipe, key: authorization.key, subtle: input.subtle,
    })
    if (endpoint === undefined) throw refused()
    runtime.own(() => endpoint.stop())
    const binding = { version: 1 as const, machineId: input.machineId,
      installationId: authorization.intent.installationId,
      machineRouteId: authorization.route,
      fingerprint, daemonInstanceId: health.daemonInstanceId }
    const controlFetch = async (request: Request): Promise<Response> => {
      const url = new URL(request.url)
      if (url.pathname !== MACHINE_SEAL_BINDING_PATH || url.search !== "") return new Response(null, { status: 404 })
      if (request.method !== "POST" || request.headers.has("authorization") ||
          request.headers.get("content-type")?.split(";")[0]?.trim() !== "application/json") return new Response(null, { status: 403 })
      if (Number(request.headers.get("content-length") ?? 0) > 2_048) return new Response(null, { status: 413 })
      let body: unknown
      try {
        const reader = request.body?.getReader()
        if (reader === undefined) return new Response(null, { status: 400 })
        const chunks: Uint8Array[] = []
        let length = 0
        try {
          for (;;) {
            const { value, done } = await reader.read()
            if (done) break
            length += value.byteLength
            if (length > 2_048) return new Response(null, { status: 413 })
            chunks.push(value)
          }
        } finally { await reader.cancel().catch(() => undefined); reader.releaseLock() }
        body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, length)))
      } catch { return new Response(null, { status: 400 }) }
      const asked = decodeMachineSealBindingRequest(body)
      if (asked === undefined || asked.machineId !== binding.machineId ||
          asked.installationId !== binding.installationId || asked.machineRouteId !== binding.machineRouteId) return new Response(null, { status: 403 })
      try {
        const currentAuthorization = await authorizeManagedPhoneTransientProbe(input)
        if (!sameEndpointPublicKey(currentAuthorization.key, authorization.key) ||
            currentAuthorization.sealFingerprint !== binding.fingerprint) return new Response(null, { status: 503 })
        const current = await probeHealthFromInertDaemon({ socketPath: service.daemon.socket.path,
          expectedGeneration: authorization.intent.artifactGeneration })
        if (current.daemonInstanceId !== binding.daemonInstanceId) return new Response(null, { status: 503 })
      } catch { return new Response(null, { status: 503 }) }
      return Response.json(binding, { headers: { "cache-control": "no-store" } })
    }
    const beforeUmask = process.umask(0o077)
    let server: ReturnType<typeof Bun.serve>
    try { server = Bun.serve({ unix: input.controlSocketPath, fetch: controlFetch }) }
    finally { process.umask(beforeUmask) }
    let controlIdentity: Awaited<ReturnType<typeof lstat>> | undefined
    runtime.own(async () => {
      server.stop(true)
      if (controlIdentity === undefined) return
      let standing: Awaited<ReturnType<typeof lstat>>
      try { standing = await lstat(input.controlSocketPath) }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return; throw error }
      if (standing.dev !== controlIdentity.dev || standing.ino !== controlIdentity.ino ||
          !standing.isSocket()) throw refused()
      await unlink(input.controlSocketPath)
    })
    await chmod(input.controlSocketPath, 0o600)
    const standing = await lstat(input.controlSocketPath)
    if (!standing.isSocket() || standing.uid !== uid || (standing.mode & 0o777) !== 0o600) throw refused()
    controlIdentity = standing
    scope.runFork(Effect.sleep(input.maximumSeconds * 1_000).pipe(Effect.tap(() => Effect.sync(() => expired.resolve()))))
    return { stop: () => runtime.dispose(), expired: expired.promise }
  } catch (error) {
    await runtime.dispose().catch((cleanup) => { throw new AggregateError([error, cleanup], "Phone-only probe and cleanup both failed.") })
    throw error
  }
}

/** The entry's foreground lifetime: systemd has its own hard RuntimeMaxSec,
 * and this owned timer asks the gateway/link/control socket to close first.
 * A signal joins the same cleanup; nothing restarts this process. */
export const runPhoneOnlyProbeEntry = async (
  argv: readonly string[],
  environment: Readonly<Record<string, string | undefined>>,
  runtime: DaemonRuntime,
): Promise<void> => {
  const input = { ...parsePhoneOnlyProbeArguments(argv, environment), runtime, subtle: crypto.subtle }
  const stopped = Promise.withResolvers<void>()
  const signal = () => stopped.resolve()
  process.once("SIGTERM", signal)
  process.once("SIGINT", signal)
  try {
    const probe = await openPhoneOnlyProbe(input)
    try { await Promise.race([stopped.promise, probe.expired]) }
    finally { await probe.stop() }
  } finally {
    process.off("SIGTERM", signal)
    process.off("SIGINT", signal)
  }
}

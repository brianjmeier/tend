import { realClock } from "../runtime/timers"
/** Held SSH carrier for one phone-only transient systemd unit. The marker,
 * exact artifact and inert persistent daemon are proved before launch. The
 * foreground systemd-run process remains owned while the sealed route is
 * probed, then its exact unit is stopped and its SSH child joined before a
 * binding can be returned for durable pinning. */

import { deriveArtifactGeneration, type LinuxArtifactDescriptor } from "./artifact-generation"
import { decodeMachineSealBinding, type MachineSealBinding, type MachineSealBindingRequest } from "./machine-endpoint"
import { managedPhoneActivationIntentCommand } from "./managed-phone-activation-intent"
import { runManagedPhoneTransientProbe,
  type ManagedPhoneTransientProbePlan } from "./managed-phone-transient-probe"
import { createSshProcessRetirer, type SshConnection, type SshCustodyProcess } from "./machine-ssh"
import { routePath } from "../../../../packages/protocol/src/route-relay-wire"
import { probePhoneEndpoint } from "./remote-maintenance-bootstrap-ssh"
import { PHONE_PROBE_ARTIFACT_PROVED, phoneProbeArtifactProofCommand,
  transientPhoneBindingReadCommand } from "./managed-phone-activation-ssh-commands"
import type { RemoteUserServicePlan } from "./remote-user-service"

const refused = (): Error => new Error("The managed machine phone-only transient was refused.")
const PROBE_SAID_LIMIT_BYTES = 4_096
const UNIT_NOT_FOUND = 4

const isAbsent = (state: { readonly exitCode: number; readonly stdout: string }): boolean =>
  state.exitCode === UNIT_NOT_FOUND && (state.stdout === "inactive\n" || state.stdout === "unknown\n")

class ProbeExited extends Error {
  constructor() {
    super("The managed machine phone-only transient was refused.")
    this.name = "ProbeExited"
  }
}

const plainProbeText = (text: string): string =>
  text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim()

const probeSaid = (stderr: ReadableStream<Uint8Array> | undefined) => {
  let tail = new Uint8Array(0)
  const reader = stderr?.getReader()
  const ended = (async () => {
    if (reader === undefined) return
    for (;;) {
      const next = await reader.read()
      if (next.done) return
      const joined = Buffer.concat([tail, next.value])
      tail = Uint8Array.from(joined.subarray(Math.max(0, joined.byteLength - PROBE_SAID_LIMIT_BYTES)))
    }
  })().catch(() => undefined)
  return {
    ended,
    text: () => plainProbeText(new TextDecoder().decode(tail)),
    release: async () => { await reader?.cancel().catch(() => undefined) },
  }
}
const cancelled = (): Error => new Error("The managed machine phone-only transient was cancelled.")
const active = (signal: AbortSignal | undefined) => { if (signal?.aborted) throw cancelled() }

const wait = (milliseconds: number, signal: AbortSignal): Promise<void> => new Promise((resolve, reject) => {
  active(signal)
  const timer = setTimeout(() => { signal.removeEventListener("abort", abort); resolve() }, milliseconds)
  const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(cancelled()) }
  signal.addEventListener("abort", abort, { once: true })
})

export const runManagedPhoneTransientOverSsh = async (input: {
  readonly connection: SshConnection
  readonly service: RemoteUserServicePlan
  readonly plan: ManagedPhoneTransientProbePlan
  readonly descriptor: LinuxArtifactDescriptor
  readonly relayUrl: string
  readonly expectedGeneration: string
  readonly signal: AbortSignal
  readonly provePersistentInert: (signal: AbortSignal) => Promise<void>
  /** Focused fake-SSH seams; the production default uses the exact private
   * control socket and a pinned sealed route. */
  readonly operations?: Readonly<{
    readBinding?: (plan: ManagedPhoneTransientProbePlan, signal: AbortSignal) => Promise<unknown>
    probeEndpoint?: typeof probePhoneEndpoint
  }>
}): Promise<MachineSealBinding> => {
  const { connection, service, plan, signal } = input
  const probeFact = input.descriptor.phoneProbeBundle
  if (plan.intent.document.machineId !== connection.id ||
      plan.intent.document.artifactGeneration !== input.expectedGeneration ||
      deriveArtifactGeneration(input.descriptor.runtime.sha256, input.descriptor.daemonBundle.sha256) !== input.expectedGeneration ||
      probeFact === undefined || plan.artifact.digest !== probeFact.sha256 || plan.artifact.bytes !== probeFact.bytes ||
      plan.artifact.path !== `${service.daemon.active.directory}/phone-probe.mjs` ||
      input.relayUrl !== plan.intent.document.relay.trimEnd()) throw refused()
  const expected: MachineSealBindingRequest = { version: 1, machineId: connection.id,
    installationId: plan.intent.document.installationId, machineRouteId: plan.machineRouteId }
  let held: SshCustodyProcess | undefined
  let stopping = false
  const heldExit = new AbortController()
  const checkHeld = () => { if (heldExit.signal.aborted) throw new ProbeExited() }
  const joined = Promise.withResolvers<void>()
  const retire = createSshProcessRetirer()
  const run = async (argv: readonly string[], signalForCommand: AbortSignal | undefined, timeoutMs = 5_000) => {
    active(signalForCommand)
    const result = await connection.runRemote(argv, { ...(signalForCommand === undefined ? {} : { signal: signalForCommand }), timeoutMs })
    active(signalForCommand)
    return result
  }
  const requireAnswer = async (argv: readonly string[], signalForCommand: AbortSignal | undefined,
    stdout: string, timeoutMs?: number) => {
    const result = await run(argv, signalForCommand, timeoutMs)
    if (result.exitCode !== 0 || result.stdout !== stdout) throw refused()
  }
  const unitState = async (signalForCommand: AbortSignal | undefined) =>
    run(["systemctl", "--user", "is-active", plan.unit], signalForCommand, 2_000)
  let launchAt = 0
  let said: ReturnType<typeof probeSaid> | undefined
  let exitStatus: number | undefined
  const quoted = (cause: unknown, heard: ReturnType<typeof probeSaid>): Error => {
    const text = heard.text()
    const status = exitStatus === undefined ? "exited" : `exited with status ${exitStatus}`
    if (text === "") return new Error(`The managed machine phone-only transient ${status} and said nothing.`, { cause })
    return new Error(`The managed machine phone-only transient ${status}; the probe said: ${text}`, { cause })
  }
  const quoteProbe = async (error: unknown): Promise<never> => {
    if (said === undefined || !heldExit.signal.aborted) throw error
    await Promise.race([said.ended, joined.promise])
    if (!(error instanceof AggregateError)) throw quoted(error, said)
    throw new AggregateError([quoted(error.errors[0], said), ...error.errors.slice(1)], error.message)
  }
  return runManagedPhoneTransientProbe({ plan, port: {
    provePersistentInert: () => input.provePersistentInert(signal),
    proveProbeArtifact: () => requireAnswer(phoneProbeArtifactProofCommand({
      runtimePath: service.daemon.active.runtimePath, activeDirectory: service.daemon.active.directory,
      ownerUid: service.owner.uid, digest: probeFact.sha256, bytes: probeFact.bytes,
    }), signal, PHONE_PROBE_ARTIFACT_PROVED),
    observeExactIntent: () => requireAnswer(managedPhoneActivationIntentCommand({
      action: "observe", runtimePath: service.daemon.active.runtimePath,
      stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid, intent: plan.intent,
    }), signal, "present-v1\n"),
    launchTransient: async () => {
      active(signal)
      launchAt = Date.now()
      held = await connection.spawnRemote(plan.argv, { signal, captureStderr: true })
      said = probeSaid(held.stderr)
      void held.exited.then(
        status => { exitStatus = status; if (!stopping) heldExit.abort(new ProbeExited()) },
        () => { if (!stopping) heldExit.abort(new ProbeExited()) },
      )
      active(signal)
      checkHeld()
    },
    proveTransientActive: async () => {
      const deadline = Math.min(launchAt + 10_000, launchAt + plan.maximumSeconds * 1_000 - 5_000)
      while (Date.now() < deadline) {
        active(signal)
        checkHeld()
        const state = await unitState(signal)
        checkHeld()
        if (state.exitCode === 0 && state.stdout === "active\n") return
        if (!["activating\n", "inactive\n", "unknown\n"].includes(state.stdout)) throw refused()
        await wait(250, signal)
      }
      throw refused()
    },
    probeSealedRoute: async () => {
      active(signal)
      const raw = input.operations?.readBinding === undefined
        ? await (async () => {
            const result = await run(transientPhoneBindingReadCommand({
              runtimePath: service.daemon.active.runtimePath,
              runtimeDirectory: service.daemon.runtimeDirectory, controlSocketPath: plan.controlSocketPath, request: expected,
            }), signal)
            if (result.exitCode !== 0 || result.stdout.length > 2_049) throw refused()
            try { return JSON.parse(result.stdout) as unknown } catch { throw refused() }
          })()
        : await input.operations.readBinding(plan, signal)
      const binding = decodeMachineSealBinding(raw, expected)
      if (binding === undefined) throw refused()
      checkHeld()
      const remaining = launchAt + plan.maximumSeconds * 1_000 - Date.now() - 5_000
      if (remaining <= 0) throw refused()
      const probeSignal = AbortSignal.any([signal, heldExit.signal, AbortSignal.timeout(remaining)])
      const url = new URL(input.relayUrl)
      if (url.protocol === "ws:") url.protocol = "http:"
      else if (url.protocol === "wss:") url.protocol = "https:"
      else if (url.protocol !== "http:" && url.protocol !== "https:") throw refused()
      url.pathname = routePath(plan.machineRouteId, "pipe")
      url.search = ""
      url.hash = ""
      await (input.operations?.probeEndpoint ?? probePhoneEndpoint)({ clock: realClock, baseUrl: url.toString(), binding,
        expectedGeneration: input.expectedGeneration, signal: probeSignal })
      active(signal)
      checkHeld()
      return binding
    },
    stopAndJoinTransient: async () => {
      stopping = true
      let stopFailure: unknown
      try {
        const stopped = await run(plan.stopArgv, undefined, 10_000)
        if (stopped.exitCode !== 0) {
          /* --collect may remove a unit as its held --wait process exits.
           * An unknown unit is safe only once that exact held process has
           * already exited, and a separate is-active read proves absence.
           * A lost launch answer has no held process and stays uncertain. */
          if (held === undefined || !heldExit.signal.aborted) throw refused()
          if (!isAbsent(await unitState(undefined))) throw refused()
        }
      } catch (error) { stopFailure = error }
      let joinFailure: unknown
      if (held !== undefined) {
        try { await retire(held) } catch (error) { joinFailure = error }
        held = undefined
      }
      joined.resolve()
      if (stopFailure !== undefined && joinFailure !== undefined) throw new AggregateError([stopFailure, joinFailure], "Transient stop and SSH join both failed.")
      if (stopFailure !== undefined) throw stopFailure
      if (joinFailure !== undefined) throw joinFailure
    },
    proveTransientStopped: async () => {
      const state = await unitState(undefined)
      if (!((state.exitCode === 3 && state.stdout === "inactive\n") || isAbsent(state))) throw refused()
    },
  } }).catch(quoteProbe).finally(() => said?.release())
}

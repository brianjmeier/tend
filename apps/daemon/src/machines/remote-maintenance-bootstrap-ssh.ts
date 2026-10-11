import { type Clock } from "../runtime/timers"
import { armDeadline } from "../runtime/deadline"
import { openSealedLine, type SealedLine, type SealSocket } from "../phone/seal-client"
import { parseRoutePath } from "../../../../packages/protocol/src/route-relay-wire"
import { MACHINE_SEAL_BINDING_MAX_BYTES, type MachineSealBinding } from "./machine-endpoint"

import {
  TEND_BUILD_ID,
  isRecord,
} from "../../../../packages/protocol/src/wire-vocabulary"

const readControlJson = async (response: Response): Promise<unknown> => {
  const reader = response.body?.getReader()
  if (reader === undefined) throw new Error("The machine control answer is empty.")
  const chunks: Uint8Array[] = []; let size = 0
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > MACHINE_SEAL_BINDING_MAX_BYTES) throw new Error("The machine control answer exceeds its bound.")
      chunks.push(value)
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks, size)))
  } finally { try { await reader.cancel() } finally { reader.releaseLock() } }
}

export type ProbePhoneEndpointInput = {
  readonly baseUrl: string
  readonly expectedGeneration: string
  readonly clock: Clock
  readonly binding: MachineSealBinding
  readonly signal?: AbortSignal
  readonly sleep?: (milliseconds: number, signal: AbortSignal) => Promise<void>
  readonly openLine?: (url: string, fingerprint: string, signal: AbortSignal) => Promise<SealedLine>
}

const probeCancelled = (): Error => new Error("The remote machine sealed phone probe was cancelled.")

export const probePhoneEndpoint = async (input: ProbePhoneEndpointInput): Promise<void> => {
  const base = new URL(input.baseUrl)
  if (base.search !== "" || base.hash !== "") {
    throw new Error("The machine phone route does not match its trusted binding.")
  }
  const routeDoor = parseRoutePath(base.pathname)
  const routePipe = routeDoor !== undefined && routeDoor.door === "pipe" && routeDoor.route === input.binding.machineRouteId
  const legacy = base.pathname === `/i/${input.binding.installationId}/m/${input.binding.machineRouteId}/`
  if (!routePipe && !legacy) {
    throw new Error("The machine phone route does not match its trusted binding.")
  }
  base.protocol = base.protocol === "https:" ? "wss:" : "ws:"
  if (legacy) base.pathname += "pipe"
  const signal = input.signal ?? new AbortController().signal
  const checkLease = () => { if (signal.aborted) throw probeCancelled() }
  const sleep = input.sleep ?? ((milliseconds: number, waiting: AbortSignal) => new Promise<void>((resolve, reject) => {
    if (waiting.aborted) { reject(probeCancelled()); return }
    const timer = input.clock.setTimeout(() => { waiting.removeEventListener("abort", cancel); resolve() }, milliseconds)
    const cancel = () => { input.clock.clearTimeout(timer); waiting.removeEventListener("abort", cancel); reject(probeCancelled()) }
    waiting.addEventListener("abort", cancel, { once: true })
  }))
  const openLine = input.openLine ?? (async (url: string, fingerprint: string, opening: AbortSignal) => {
    const socket = new WebSocket(url) as unknown as SealSocket
    const closeOnAbort = () => { try { socket.close(1001, "activation cancelled") } catch { } }
    opening.addEventListener("abort", closeOnAbort, { once: true })
    try {
      if (opening.aborted) closeOnAbort()
      return await openSealedLine({ socket, fingerprint, timers: input.clock, handshakeTimeoutMs: 5_000 })
    } finally { opening.removeEventListener("abort", closeOnAbort) }
  })
  const deadline = input.clock.now() + 180_000
  for (let attempt = 0; attempt < 720 && input.clock.now() < deadline; attempt += 1) {
    checkLease()
    let line: SealedLine | undefined
    const abort = new AbortController()
    const timeout = armDeadline({ ms: 5_000, timers: input.clock }, () => abort.abort(new DOMException("The phone endpoint probe timed out.", "TimeoutError")))
    const fetchSignal = AbortSignal.any([signal, abort.signal])
    try {
      line = await openLine(base.toString(), input.binding.fingerprint, fetchSignal)
      checkLease()
      const health = await line.fetch("/v1/health", { signal: fetchSignal })
      const value = await readControlJson(health)
      checkLease()
      const board = await line.fetch("/v1/board/stream", { signal: fetchSignal })
      const refused = await readControlJson(board)
      checkLease()
      if (health.status === 200 && isRecord(value) && value.status === "ready" && value.gateway === true &&
          value.daemonInstanceId === input.binding.daemonInstanceId && value.buildId === TEND_BUILD_ID &&
          value.artifactGeneration === input.expectedGeneration && board.status === 401 && isRecord(refused) &&
          isRecord(refused.error) && refused.error.code === "device-unpaired") return
    } catch { }
    finally {
      timeout.release()
      if (line !== undefined) { line.close(); await line.closed }
      checkLease()
    }
    await sleep(250, signal)
    checkLease()
  }
  checkLease()
  throw new Error("The remote machine sealed phone endpoint did not become ready.")
}

export { machinePhoneProjection } from "./machine-phone-projection"

export const publishMachineGatewayCommand = (input: {
  readonly runtimePath: string; readonly path: string; readonly ownerUid: string; readonly contents: string
}): Readonly<{ argv: readonly string[]; stdin: string }> => ({
  argv: [input.runtimePath, "--managed-phone-maintenance-v1", "gateway-publish", input.path, input.ownerUid],
  stdin: input.contents,
})

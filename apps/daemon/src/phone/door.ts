import { decodeWith } from "../../../../packages/protocol/src/decode"
import { pushChoice } from "../../../../packages/protocol/src/notifications"
import { HEALTH_PATH } from "../../../../packages/protocol/src/health"
import { base64UrlOf, fromBase64Url } from "../../../../packages/protocol/src/keys"
import { DOOR_REQUESTS, LINE_REQUEST_BYTES_BOUND, lineControl, linePieces, mayNotCall, pairMessage, PHONE_CALLS_BEFORE_PICKER, PHONE_NOT_PAIRED, PHONE_REVOKED, PHONE_UNPAIRED, proveMessage, PROVE_MS, readLineAsk, type LineAsk, type LineTold } from "../../../../packages/protocol/src/phone"
import { ROUTE_NONCE_BYTES } from "../../../../packages/protocol/src/relay"
import { daemonSeal, readSealed, type Seal, type Welcomed } from "../../../../packages/protocol/src/seal"
import { isWireHealthPath, wireHealthPath, WIRE_MARK } from "../../../../packages/protocol/src/wire"
import { done } from "../../../../packages/tend/src/answers"
import type { Cryptography, KeyPair, Random, Serve, Served, Timers } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import { PHONE_CALLS, PHONE_STREAMS } from "../serve/index"
import { serially } from "../scope/serial"
import type { Device, Devices } from "./devices"
import type { PipeCarrier, PipeDoor } from "./link"
import { TOLD, type ToldCode, type ToldRelay } from "./told"
import { isPriorMark, phoneWires, PICKING_MARKS, PRIOR_MARKS, type PhoneWire, type PriorMark } from "./wires"

export const SEAL_OPEN_MS = 10_000

export const DONE_CODE = 1000
export const REFUSED_CODE = 4403
export const BROKEN_CODE = 4400
export const SILENT_CODE = 4408
export const BUSY_CODE = 1013

type Request = Extract<LineAsk, { readonly kind: "request" }>
type Pair = Extract<LineAsk, { readonly kind: "pair" }>
type Prove = Extract<LineAsk, { readonly kind: "prove" }>

type Filling = { readonly asked: Request; readonly pieces: Uint8Array[]; have: number }

type HealthAsked = "plain" | "current" | "unknown" | PriorMark

type WireAsked = "nothing" | HealthAsked

type Who = { readonly kind: "stranger"; readonly asked: WireAsked } | { readonly kind: "device"; readonly device: Device; readonly wire: PhoneWire; readonly current: boolean }

export type DoorDevices = Pick<Devices, "pair" | "known" | "holds" | "seen" | "subscribe"> & {
  opened(id: string, end: () => void): () => void
  unpair(id: string): Promise<boolean>
}

export type DoorOptions = {
  readonly crypto: Cryptography
  readonly random: Random
  readonly key: KeyPair
  readonly fingerprint: string
  readonly clock: Timers
  readonly serve: Serve
  readonly app: string
  readonly devices: DoorDevices
  readonly carrier: PipeCarrier
  readonly report: Report
}

const JSON_TYPE: readonly (readonly [string, string])[] = [["content-type", "application/json"]]

const refusalServed = (status: number, kind: string, why: string): Served => ({ kind: "whole", status, headers: JSON_TYPE, body: new TextEncoder().encode(JSON.stringify({ error: { kind, why } })) })

const NOT_SIGNED = "the pairing was not signed for the computer"
const PROVED_ALREADY = "this line has proved its phone already"
export const NOT_REMOVED = "the computer could not remove this phone from its list, so it may still list it"
const RPC = "/v1/rpc/"
const UNPAIR = `${RPC}phone.unpair`

type Way = { readonly kind: "open"; readonly path: string; readonly asApp: boolean; readonly wire: PhoneWire } | { readonly kind: "refused"; readonly served: Served }

type Answered = { readonly served: Served; readonly then: { readonly code: ToldCode; readonly reason: ToldRelay } | null }

const staying = (served: Served): Answered => ({ served, then: null })

export const phoneWay = (method: string, path: string, current = false): { readonly kind: "health"; readonly asked: HealthAsked } | { readonly kind: "app" } | { readonly kind: "refused"; readonly served: Served } => {
  if (method === "GET" && path === HEALTH_PATH) return { kind: "health", asked: "plain" }
  const prior = PRIOR_MARKS.find((mark) => path === wireHealthPath(mark))
  if (method === "GET" && prior !== undefined) return { kind: "health", asked: prior }
  if (method === "GET" && isWireHealthPath(path)) return { kind: "health", asked: path === wireHealthPath(WIRE_MARK) ? "current" : "unknown" }
  if (PHONE_STREAMS.some(([one, at]) => one === method && at === path)) return { kind: "app" }
  if (method === "POST" && path.startsWith(RPC)) {
    const name = path.slice(RPC.length)
    const calls: ReadonlySet<string> = current ? PHONE_CALLS : PHONE_CALLS_BEFORE_PICKER
    return calls.has(name) ? { kind: "app" } : { kind: "refused", served: refusalServed(403, "unauthorized", mayNotCall(name)) }
  }
  return { kind: "refused", served: refusalServed(404, "unknown", `nothing a phone may call is served at ${method} ${path}`) }
}

const joined = (pieces: readonly Uint8Array[], length: number): Uint8Array => {
  const whole = new Uint8Array(length)
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }
  return whole
}

type Shake = { readonly kind: "hello" } | { readonly kind: "welcomed"; readonly welcomed: Welcomed } | { readonly kind: "sealed"; readonly seal: Seal }

export const sealedDoor = (options: DoorOptions): PipeDoor => {
  const { carrier, clock, report, devices } = options
  let shake: Shake = { kind: "hello" }
  let gone = false
  const wires = phoneWires(WIRE_MARK)
  let who: Who = { kind: "stranger", asked: "nothing" }
  let challenge: string | null = null
  let letGo: () => void = () => {}
  const inbound = serially()
  const outbound = serially()
  const flights = new Map<number, AbortController>()
  const filling = new Map<number, Filling>()
  const dropping = new Map<number, number>()
  let held = 0
  let proving: unknown = null
  let removal: Promise<boolean> | null = null

  const end = (): void => {
    if (gone) return
    gone = true
    clock.clearTimeout(opening)
    if (proving !== null) clock.clearTimeout(proving)
    letGo()
    for (const flight of flights.values()) flight.abort()
    flights.clear()
    filling.clear()
    dropping.clear()
  }

  const finish = (code: ToldCode, reason: ToldRelay): void => {
    if (gone) return
    end()
    carrier.close(code, reason)
  }

  const opening = clock.setTimeout(() => {
    if (shake.kind !== "sealed") finish(SILENT_CODE, TOLD.sealLate)
  }, SEAL_OPEN_MS)

  const queued = (send: () => Promise<boolean>): Promise<boolean> =>
    outbound(async () => (gone ? false : send())).catch((error: unknown) => {
      report("sealing a frame for the phone", error)
      finish(BROKEN_CODE, TOLD.sealBroken)
      return false
    })

  const sendPlain = (plain: Uint8Array): Promise<boolean> =>
    queued(async () => {
      if (shake.kind !== "sealed") return false
      return carrier.send(await shake.seal.seal(plain))
    })

  const tell = (told: LineTold): Promise<boolean> => sendPlain(lineControl(told))

  const sendServed = async (id: number, served: Served, signal: AbortSignal): Promise<void> => {
    if (!(await tell({ kind: "answer", id, status: served.status }))) return
    if (served.kind === "whole") {
      for (const piece of linePieces(id, served.body)) if (!(await sendPlain(piece))) return
    } else {
      for await (const line of served.lines) {
        if (signal.aborted) break
        for (const piece of linePieces(id, line)) if (!(await sendPlain(piece))) return
      }
    }
    if (!signal.aborted) await tell({ kind: "end", id })
  }

  const wireOf = (asked: WireAsked): PhoneWire => {
    if (isPriorMark(asked)) return wires.prior(asked)
    return asked === "plain" ? wires.unasked : wires.asked
  }

  // A phone that asked for its own wire keeps it; asking plainly after does not take it back.
  const healthWire = (asked: HealthAsked): PhoneWire => {
    if (who.kind === "device") return who.wire
    who = { kind: "stranger", asked: asked === "plain" && who.asked !== "nothing" ? who.asked : asked }
    return wireOf(who.asked)
  }

  const wayOf = (asked: Request): Way => {
    const way = phoneWay(asked.method, asked.path, who.kind === "device" && who.current)
    if (way.kind === "health") return { kind: "open", path: HEALTH_PATH, asApp: false, wire: healthWire(way.asked) }
    if (who.kind === "stranger") return { kind: "refused", served: refusalServed(401, "unauthorized", PHONE_UNPAIRED) }
    if (!devices.holds(who.device.id)) return { kind: "refused", served: refusalServed(401, "unauthorized", PHONE_REVOKED) }
    return way.kind === "refused" ? way : { kind: "open", path: asked.path, asApp: true, wire: who.wire }
  }

  const unpaired = async (device: Device): Promise<Answered> => {
    letGo()
    letGo = () => {}
    removal ??= devices.unpair(device.id)
    const removed = await removal.catch((error: unknown) => {
      report("removing a phone that asked to be removed", error)
      return null
    })
    if (removed === null) return { served: refusalServed(500, "machine", NOT_REMOVED), then: { code: BROKEN_CODE, reason: TOLD.lineDone } }
    if (!removed) return { served: refusalServed(401, "unauthorized", PHONE_REVOKED), then: { code: REFUSED_CODE, reason: TOLD.revoked } }
    return { served: { kind: "whole", status: 200, headers: JSON_TYPE, body: new TextEncoder().encode(JSON.stringify(done("unpaired", device.id))) }, then: { code: DONE_CODE, reason: TOLD.lineDone } }
  }

  const subscribe = async (device: Device, body: Uint8Array): Promise<Answered> => {
    let input: unknown
    try {
      input = JSON.parse(new TextDecoder().decode(body))
    } catch {
      return staying(refusalServed(400, "invalid", "The notification address is not JSON."))
    }
    const read = decodeWith(pushChoice, input)
    if (read.kind === "refused") return staying(refusalServed(400, "invalid", read.why))
    if (!(await devices.subscribe(device.id, read.value))) return staying(refusalServed(409, "invalid", "Push notifications are not configured on this computer."))
    return staying({ kind: "whole", status: 200, headers: JSON_TYPE, body: new TextEncoder().encode(JSON.stringify(done("push", read.value.kind))) })
  }

  const servedFor = (asked: Request, body: Uint8Array, signal: AbortSignal): Promise<Answered> => {
    const way = wayOf(asked)
    if (way.kind === "refused") return Promise.resolve(staying(way.served))
    if (who.kind === "device" && asked.method === "POST" && asked.path === `${RPC}phone.push`) return subscribe(who.device, body)
    if (who.kind === "device" && asked.method === "POST" && asked.path === UNPAIR) return unpaired(who.device)
    if (who.kind === "device") {
      devices.seen(who.device.id).catch((error: unknown) => report("writing when a phone was last seen", error))
    }
    const headers: readonly (readonly [string, string])[] = way.asApp ? [["authorization", `Bearer ${options.app}`]] : []
    return options.serve({ method: asked.method, path: way.path, headers, body, signal }).then((served) => staying(way.wire.served(way.path, served)))
  }

  const answer = async (asked: Request, body: Uint8Array): Promise<void> => {
    const flight = new AbortController()
    flights.set(asked.id, flight)
    try {
      const answered = await servedFor(asked, body, flight.signal)
      await sendServed(asked.id, answered.served, flight.signal)
      if (answered.then !== null) finish(answered.then.code, answered.then.reason)
    } catch (error) {
      if (flight.signal.aborted) return
      report(`answering ${asked.method} ${asked.path} for a phone`, error)
      await tell({ kind: "cut", id: asked.id, why: "Tend could not answer that" })
    } finally {
      if (flights.get(asked.id) === flight) flights.delete(asked.id)
    }
  }

  const dispatch = (asked: Request, body: Uint8Array): void => {
    answer(asked, body).catch((error: unknown) => report(`answering ${asked.method} ${asked.path} for a phone`, error))
  }

  const request = (asked: Request): void => {
    if (who.kind === "stranger" && asked.bytes > 0) {
      finish(REFUSED_CODE, TOLD.strangerBody)
      return
    }
    if (flights.has(asked.id) || filling.has(asked.id) || dropping.has(asked.id)) {
      finish(BROKEN_CODE, TOLD.idInUse)
      return
    }
    if (flights.size + filling.size >= DOOR_REQUESTS) {
      if (asked.bytes > 0 && dropping.size < DOOR_REQUESTS) dropping.set(asked.id, asked.bytes)
      sendServed(asked.id, refusalServed(503, "machine", `a phone asks at most ${DOOR_REQUESTS} things at once`), new AbortController().signal).catch((error: unknown) => report("telling a phone the door is busy", error))
      return
    }
    if (asked.bytes === 0) dispatch(asked, new Uint8Array())
    else filling.set(asked.id, { asked, pieces: [], have: 0 })
  }

  const dropped = (id: number, data: Uint8Array): boolean => {
    const left = dropping.get(id)
    if (left === undefined || data.length > left) return false
    if (data.length === left) dropping.delete(id)
    else dropping.set(id, left - data.length)
    return true
  }

  const piece = (id: number, data: Uint8Array): void => {
    if (dropped(id, data)) return
    const waiting = filling.get(id)
    if (waiting === undefined || waiting.have + data.length > waiting.asked.bytes) {
      finish(BROKEN_CODE, TOLD.strayBytes)
      return
    }
    if (held + data.length > LINE_REQUEST_BYTES_BOUND) {
      finish(BUSY_CODE, TOLD.tooMuchAtOnce)
      return
    }
    held += data.length
    waiting.pieces.push(data.slice())
    waiting.have += data.length
    if (waiting.have < waiting.asked.bytes) return
    filling.delete(id)
    held -= waiting.have
    dispatch(waiting.asked, joined(waiting.pieces, waiting.have))
  }

  const sessionOf = (): string => (shake.kind === "sealed" ? shake.seal.session : "")

  const signedBy = async (key: Pair["key"], message: Uint8Array, signature: string): Promise<boolean> => {
    const publicKey = fromBase64Url(key)
    const bytes = fromBase64Url(signature)
    return publicKey !== null && bytes !== null && options.crypto.verify(publicKey, message, bytes)
  }

  const admit = async (device: Device): Promise<void> => {
    if (gone || who.kind === "device") return
    const wire = wireOf(who.asked)
    // A current client asks only plain health when that already returns the current mark.
    const current = who.asked === "current" || PICKING_MARKS.includes(who.asked) || (who.asked === "plain" && wire === wires.asked)
    who = { kind: "device", device, wire, current }
    if (proving !== null) clock.clearTimeout(proving)
    proving = null
    letGo = devices.opened(device.id, () => finish(REFUSED_CODE, TOLD.revoked))
    carrier.admit()
    await tell({ kind: "admitted", device: device.id, name: device.name })
  }

  const pair = async (asked: Pair): Promise<void> => {
    if (who.kind === "device") {
      await tell({ kind: "denied", why: PROVED_ALREADY })
      return
    }
    if (challenge === null || !(await signedBy(asked.key, pairMessage(options.fingerprint, sessionOf(), asked.code, challenge), asked.signature))) {
      await tell({ kind: "denied", why: NOT_SIGNED })
      return
    }
    const paired = await devices.pair(asked.code, asked.key, asked.name)
    if (paired.kind === "refused") await tell({ kind: "denied", why: paired.why })
    else await admit(paired.device)
  }

  const prove = async (asked: Prove): Promise<void> => {
    if (who.kind === "device") {
      await tell({ kind: "denied", why: PROVED_ALREADY })
      return
    }
    if (challenge === null || !(await signedBy(asked.key, proveMessage(options.fingerprint, sessionOf(), challenge), asked.signature))) {
      await tell({ kind: "denied", why: NOT_SIGNED })
      return
    }
    const known = await devices.known(asked.key)
    if (known === null) await tell({ kind: "denied", why: PHONE_NOT_PAIRED })
    else await admit(known)
  }

  const control = async (text: string): Promise<void> => {
    const asked = readLineAsk(text)
    if (asked === null) finish(BROKEN_CODE, TOLD.notAControl)
    else if (asked.kind === "request") request(asked)
    else if (asked.kind === "pair") await pair(asked)
    else if (asked.kind === "prove") await prove(asked)
    else {
      flights.get(asked.id)?.abort()
      held -= filling.get(asked.id)?.have ?? 0
      filling.delete(asked.id)
      dropping.delete(asked.id)
    }
  }

  const welcome = async (bytes: Uint8Array): Promise<void> => {
    const outcome = await daemonSeal(options.crypto, options.key, bytes)
    if (gone) return
    if (outcome.kind === "refused") {
      finish(REFUSED_CODE, outcome.why)
      return
    }
    shake = { kind: "welcomed", welcomed: outcome }
    await queued(() => carrier.send(outcome.welcome))
  }

  const opened = async (welcomed: Welcomed, bytes: Uint8Array): Promise<void> => {
    const outcome = await welcomed.finish(bytes)
    if (gone) return
    if (outcome.kind === "refused") {
      finish(REFUSED_CODE, outcome.why)
      return
    }
    shake = { kind: "sealed", seal: outcome.seal }
    clock.clearTimeout(opening)
    proving = clock.setTimeout(() => {
      proving = null
      if (who.kind === "stranger") finish(SILENT_CODE, TOLD.proveLate)
    }, PROVE_MS)
    const drawn = new Uint8Array(ROUTE_NONCE_BYTES)
    options.random.fill(drawn)
    challenge = base64UrlOf(drawn)
    await tell({ kind: "challenge", nonce: challenge })
  }

  const hear = async (bytes: Uint8Array): Promise<void> => {
    if (gone) return
    if (shake.kind === "hello") {
      await welcome(bytes)
      return
    }
    if (shake.kind === "welcomed") {
      await opened(shake.welcomed, bytes)
      return
    }
    const read = await readSealed(shake.seal, bytes)
    if (gone) return
    if (read.kind === "broken") finish(BROKEN_CODE, read.why)
    else if (read.frame.kind === "control") await control(read.frame.text)
    else piece(read.frame.id, read.frame.data)
  }

  return {
    heard: (bytes) => {
      void inbound(async () => {
        await hear(bytes)
        await carrier.read(bytes.length)
      }).catch((error: unknown) => {
        report("reading a frame from a phone", error)
        finish(BROKEN_CODE, TOLD.sealBroken)
      })
    },
    ended: end,
  }
}

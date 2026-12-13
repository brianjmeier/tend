import { BuildId, HEALTH_PATH } from "../../protocol/src/index"
import { base64UrlOf } from "../../protocol/src/keys"
import { DOOR_REQUESTS, PROVE_MS, lineControl, linePieces, pairMessage, proveMessage, readLineTold, type DeviceKey, type LineMethod, type LineTold } from "../../protocol/src/phone"
import { ackBatcher, encodePipeAck, ROUTE_ENDPOINT_AWAY_CODE, routePath } from "../../protocol/src/relay"
import { phoneHello, readSealed, type Seal } from "../../protocol/src/seal"
import { wireHealthPath, wireMet, type WireMet, type WireOurs } from "../../protocol/src/wire"
import { within, type Cryptography, type KeyPair, type Line, type LineDialed, type Lines, type Timers } from "../../world/src/index"
import { parsedJson } from "./index"

export const DIAL_MS = 10_000
export const SEAL_MS = 10_000
export const LINE_DOWN = "the line to the computer through the relay is down"
export const UNANSWERED = "the computer ended an answer before it said how it went"

export type Reach = { readonly lines: Lines; readonly crypto: Cryptography; readonly clock: Timers }

export type Place = { readonly relay: string; readonly route: string; readonly seal: string }

export type Differs = Extract<WireMet, { readonly kind: "differs" }>

export type Refusal = "closed" | "unsealed" | "unread" | "unproved" | "broken" | "failed"

export type Down =
  | { readonly kind: "no-relay" }
  | { readonly kind: "away" }
  | { readonly kind: "refused"; readonly refusal: Refusal }
  | { readonly kind: "dropped" }
  | { readonly kind: "unpaired"; readonly why: string }
  | { readonly kind: "outdated"; readonly met: Differs }

export type Heard = {
  status(status: number): void
  bytes(bytes: Uint8Array): void
  end(): void
  lost(why: string): void
}

export type SealedLine = {
  ask(method: LineMethod, path: string, body: Uint8Array, heard: Heard): () => void
  readonly ended: Promise<Down>
  close(): void
}

export type Admit = { readonly kind: "pair"; readonly code: string; readonly name: string } | { readonly kind: "prove" }

type Admitted = Extract<LineTold, { readonly kind: "admitted" }>

type Verdict = Extract<LineTold, { readonly kind: "admitted" | "denied" }>

export type Opening = { readonly kind: "open"; readonly line: SealedLine; readonly admitted: Admitted } | { readonly kind: "denied"; readonly why: string } | { readonly kind: "down"; readonly down: Down }

export type Stage = "sealing" | "proving"

export const pipeOf = (place: Place): string => `${place.relay.replace(/^http/, "ws")}${routePath(place.route, "pipe")}`

export const deviceKeyOf = (device: KeyPair): DeviceKey => base64UrlOf(device.public)

const closedDown = (code: number, sealed: boolean): Down => {
  if (code === ROUTE_ENDPOINT_AWAY_CODE) return { kind: "away" }
  return sealed ? { kind: "dropped" } : { kind: "refused", refusal: "closed" }
}

const joined = (pieces: readonly Uint8Array[]): Uint8Array => {
  const whole = new Uint8Array(pieces.reduce((total, piece) => total + piece.length, 0))
  pieces.reduce((at, piece) => {
    whole.set(piece, at)
    return at + piece.length
  }, 0)
  return whole
}

export type Whole = { readonly kind: "whole"; readonly status: number; readonly body: Uint8Array } | { readonly kind: "lost"; readonly why: string }

export const wholeOf = (line: SealedLine, method: LineMethod, path: string, body: Uint8Array): Promise<Whole> =>
  new Promise((resolve) => {
    let status: number | null = null
    const pieces: Uint8Array[] = []
    line.ask(method, path, body, {
      status: (said) => {
        status = said
      },
      bytes: (bytes) => pieces.push(bytes.slice()),
      end: () => resolve(status === null ? { kind: "lost", why: UNANSWERED } : { kind: "whole", status, body: joined(pieces) }),
      lost: (why) => resolve({ kind: "lost", why }),
    })
  })

type Theirs = { readonly wire: string | null; readonly build: BuildId }

const theirsOf = (whole: Whole): Theirs | null => {
  if (whole.kind !== "whole" || whole.status !== 200) return null
  const parsed = parsedJson(new TextDecoder().decode(whole.body))
  if (parsed.kind === "broken" || typeof parsed.value !== "object" || parsed.value === null) return null
  const { wire, build } = parsed.value as { readonly wire?: unknown; readonly build?: unknown }
  const named = typeof build === "string" ? BuildId.parse(build) : null
  if (named === null || named.kind !== "id") return null
  return { wire: typeof wire === "string" ? wire : null, build: named.id }
}


type Challenge = { readonly nonce: string; readonly session: string }

export const openLine = async (reach: Reach, place: Place, device: KeyPair, admit: Admit, ours: WireOurs, staged: (stage: Stage) => void, stop: AbortSignal): Promise<Opening> => {
  const { crypto, clock } = reach
  const hello = await phoneHello(crypto, place.seal)
  const ended = Promise.withResolvers<Down>()
  const challenged = Promise.withResolvers<Challenge>()
  const verdicts: Array<(verdict: Verdict) => void> = []
  const asked = new Map<number, Heard>()
  const queued: Array<{ readonly start: () => void; readonly heard: Heard }> = []
  let seal: Seal | null = null
  let line: Line | null = null
  let reading: Promise<void> = Promise.resolve()
  let sending: Promise<void> = Promise.resolve()
  let next = 1
  let gone = false
  const acked = ackBatcher((bytes) => line?.send(encodePipeAck(bytes)))

  const over = (down: Down): void => {
    if (gone) return
    gone = true
    ended.resolve(down)
    for (const heard of [...asked.values(), ...queued.map((one) => one.heard)]) heard.lost(LINE_DOWN)
    asked.clear()
    queued.length = 0
  }

  const freed = (): void => queued.shift()?.start()

  const close = (code: number, down: Down): Down => {
    over(down)
    line?.close(code, down.kind)
    return down
  }

  const told = (said: LineTold, opened: Seal): void => {
    if (said.kind === "challenge") return challenged.resolve({ nonce: said.nonce, session: opened.session })
    if (said.kind === "admitted" || said.kind === "denied") return verdicts.shift()?.(said)
    const heard = asked.get(said.id)
    if (heard === undefined) return
    if (said.kind === "answer") return heard.status(said.status)
    asked.delete(said.id)
    if (said.kind === "end") heard.end()
    else heard.lost(said.why)
    freed()
  }

  const heardSealed = async (bytes: Uint8Array): Promise<void> => {
    if (gone) return
    if (seal === null) {
      const finished = await hello.finish(bytes)
      line?.send(finished.finished)
      seal = finished.seal
      return
    }
    const opened = seal
    const read = await readSealed(opened, bytes)
    if (read.kind === "broken") throw new Error(read.why)
    if (read.frame.kind === "chunk") return asked.get(read.frame.id)?.bytes(read.frame.data)
    const said = readLineTold(read.frame.text)
    if (said !== null) told(said, opened)
  }

  const dialled = reach.lines.dial(pipeOf(place), {
    text: () => {},
    bytes: (message) => {
      reading = reading
        .then(() => heardSealed(message))
        .then(() => acked(message.length))
        .catch(() => void close(1002, { kind: "refused", refusal: "broken" }))
    },
    closed: (code) => {
      reading = reading.then(() => over(closedDown(code, seal !== null)))
    },
  })
  const dialing = await within(clock, DIAL_MS, dialled, (): LineDialed => {
    void dialled.then((late) => (late.kind === "open" ? late.line.close(1000, "dialled too late") : undefined))
    return { kind: "unreachable", why: "late" }
  })
  if (dialing.kind !== "open") return { kind: "down", down: { kind: "no-relay" } }
  line = dialing.line
  if (stop.aborted) return { kind: "down", down: close(1000, { kind: "dropped" }) }
  stop.addEventListener("abort", () => void close(1000, { kind: "dropped" }), { once: true })
  staged("sealing")
  line.send(hello.hello)

  const plain = (bytes: Uint8Array): void => {
    sending = sending.then(async () => {
      if (gone || seal === null) return
      line?.send(await seal.seal(bytes))
    })
  }

  const sealedLine: SealedLine = {
    ask: (method, path, body, heard) => {
      if (gone) {
        heard.lost(LINE_DOWN)
        return () => {}
      }
      let id: number | null = null
      const start = (): void => {
        id = next
        next += 1
        asked.set(id, heard)
        plain(lineControl({ kind: "request", id, method, path, bytes: body.length }))
        for (const piece of linePieces(id, body)) plain(piece)
      }
      const waiting = { start, heard }
      if (asked.size < DOOR_REQUESTS) start()
      else queued.push(waiting)
      return () => {
        if (id === null) return void queued.splice(queued.indexOf(waiting), 1)
        if (!asked.delete(id)) return
        plain(lineControl({ kind: "abort", id }))
        freed()
      }
    },
    ended: ended.promise,
    close: () => void close(1000, { kind: "dropped" }),
  }

  const challenge = await within(clock, SEAL_MS, Promise.race([challenged.promise, ended.promise]), (): Down => close(1000, { kind: "refused", refusal: "unsealed" }))
  if (!("nonce" in challenge)) return { kind: "down", down: challenge }

  const failed = (): Opening => ({ kind: "down", down: close(1000, { kind: "refused", refusal: "failed" }) })

  const healthOf = (path: string): Promise<Whole> => wholeOf(sealedLine, "GET", path, new Uint8Array())

  const theirsAsked = async (): Promise<Theirs | null> => {
    const plain = theirsOf(await healthOf(HEALTH_PATH))
    if (plain === null || plain.wire === ours.wire) return plain
    const asked = await healthOf(wireHealthPath(ours.wire))
    // Before proof, an older door answers 401 for everything except the plain health path.
    if (asked.kind === "whole" && (asked.status === 401 || asked.status === 404)) return plain
    return theirsOf(asked)
  }

  const proved = async ({ nonce, session }: Challenge): Promise<Opening> => {
    const theirs = await theirsAsked()
    if (gone) return { kind: "down", down: await ended.promise }
    if (theirs === null) return { kind: "down", down: close(1000, { kind: "refused", refusal: "unread" }) }
    const met = wireMet(ours, theirs)
    if (met.kind === "differs") return { kind: "down", down: close(1000, { kind: "outdated", met }) }
    staged("proving")
    const message = admit.kind === "pair" ? pairMessage(place.seal, session, admit.code, nonce) : proveMessage(place.seal, session, nonce)
    const signature = base64UrlOf(await crypto.sign(device.secret, message))
    const key = deviceKeyOf(device)
    const verdict = await new Promise<Verdict | Down>((resolve) => {
      verdicts.push(resolve)
      void ended.promise.then(resolve)
      plain(lineControl(admit.kind === "pair" ? { kind: "pair", code: admit.code, key, name: admit.name, signature } : { kind: "prove", key, signature }))
    })
    if (verdict.kind === "denied") {
      close(1000, { kind: "unpaired", why: verdict.why })
      return { kind: "denied", why: verdict.why }
    }
    if (verdict.kind !== "admitted") return { kind: "down", down: verdict }
    return { kind: "open", line: sealedLine, admitted: verdict }
  }

  return within(clock, PROVE_MS, proved(challenge).catch(failed), (): Opening => ({ kind: "down", down: close(1000, { kind: "refused", refusal: "unproved" }) }))
}

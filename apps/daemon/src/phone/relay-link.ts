/**
 * One daemon endpoint's outbound carrier to the Tend relay.
 *
 * Home and machine authority deliberately live in small adapters. This
 * module owns only their common mechanics: redial, sealed pipes, and liveness.
 */

import { decodeChunk, encodeChunk, parseControl, type RelayControl } from "../../../../packages/protocol/src/frames"

import { ANSWER_SEND_CEILING_BYTES, ANSWER_SEND_STALL_MS } from "../transport/answer-frames"
import type { DaemonScope } from "../runtime/daemon-runtime"
import type { SealKey } from "./seal"
import { realTimers, type Timers } from "../runtime/timers"
import { openSealedDoor, SEAL_REFUSED_CODE, type SealedDoor } from "./sealed-door"

/** The app's relay: the Cloudflare Worker (relay/worker.ts), free to run
 *  and blind to what it carries. Settings › Phone lets a person dial
 *  another; TEND_RELAY_URL and <state>/relay.url are a developer's. */
export const DEFAULT_RELAY_URL = "wss://tend-relay.tend-relay.workers.dev/hosts"
export const RELAY_LINK_LADDER_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000] as const
export const RELAY_LINK_SEND_CEILING_BYTES = ANSWER_SEND_CEILING_BYTES
export const RELAY_LINK_SEND_STALL_MS = ANSWER_SEND_STALL_MS
/** The link probes its relay every thirty seconds — a hibernating
 *  Durable Object bills each wake, and the relay's own silence bound is a
 *  minute — and gives a pong ten seconds. A late pong is a missed
 *  heartbeat: the next probe goes at once, and only the policy's count of
 *  misses (four by default, never one) hangs the line up. */
export const RELAY_LINK_HEARTBEAT_INTERVAL_MS = 30_000
export const RELAY_LINK_HEARTBEAT_TIMEOUT_MS = 10_000
/** The relay greets a dialled home at once; a socket that opens and never
 *  says hello is a dead hop, not a slow one. The greeting also waits out
 *  the relay's own authentication budgets — five silent seconds plus ten
 *  admitted ones — so this is longer than either. */
export const RELAY_LINK_HELLO_DEADLINE_MS = 20_000

import {
  type HomeLinkState,
  type HomeLinkStatus,
} from "../../../../packages/protocol/src/phone-gateway-wire"
import { RELAY_DOORS, type RelayDoor } from "../../../../packages/protocol/src/relay-routes"
import { isBuildIdentity } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  HEARTBEAT_MISSES_BEFORE_DEAD,
  RECONNECT_GRACE_MS,
  type ConnectionFailureReason,
  type ConnectionState,
} from "../../../../packages/protocol/src/connection-state"
import { armDeadline, type ArmedDeadline } from "../runtime/deadline"
import { daemonLog, type DaemonLog } from "../runtime/daemon-log"
import { reporterOf } from "../runtime/report"

/** Where the link-up line goes: the daemon log (CS-01), or a test's. */
export type RelayLinkLog = Pick<DaemonLog, "info">

/** What the relay said it was in its hello, as far as the daemon repeats
 *  it: a build shaped like one, and the doors it named from `RELAY_DOORS`. */
export type RelayFacts = { readonly build?: string; readonly doors?: readonly RelayDoor[] }

/** The hello's `version` and `doors`, read tolerantly and narrowly: a
 *  relay too old to say either is still a relay, and a malformed field is
 *  an absent one. The relay is one the user pasted, so what it says goes
 *  to the log, the status and Settings only through the vocabulary — a
 *  build is bounded like every build identity (64 characters), a door is
 *  one of the three words, and a list naming none is not a list. */
export const relayFactsOf = (
  control: Extract<RelayControl, { t: "hello" }>,
): RelayFacts => {
  const named: readonly unknown[] = Array.isArray(control.doors) ? control.doors : []
  const doors = RELAY_DOORS.filter((door) => named.includes(door))
  return {
    ...(isBuildIdentity(control.version) ? { build: control.version } : {}),
    ...(doors.length === 0 ? {} : { doors }),
  }
}

/** The one line the daemon logs when its relay link comes up. */
export const relayLinkUpLine = (relayUrl: string, facts: RelayFacts): string =>
  `The relay link is up: ${relayUrl} (build ${facts.build ?? "unknown"}, doors ${facts.doors?.join(", ") ?? "unknown"}).`

/** What the link needs of a socket — the browser-shaped WebSocket Bun ships. */
export type LinkSocket = {
  binaryType: string
  readonly readyState: number
  readonly bufferedAmount?: number
  send(data: string | Uint8Array): void
  close(code?: number, reason?: string): void
  removeEventListener?(type: string, listener: (...args: never[]) => void): void
  addEventListener(type: "open", listener: () => void): void
  addEventListener(type: "close", listener: (event: { code: number; reason: string }) => void): void
  addEventListener(type: "error", listener: () => void): void
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void
}

export type RelayLink = {
  status(): HomeLinkStatus
  /** Dial, and keep dialing until told otherwise. A terminal refusal is
   *  forgotten: this is the person's hand. */
  connect(): void
  /** Hang up and stay off. */
  disconnect(): void
  /** The world moved (a wake, a network path): a pending redial goes now
   *  from the first rung, a connected link is probed at once. A terminal
   *  refusal is not a thing a wake fixes and stays. */
  rearm(): void
  /** Sealed pipes open through this link right now. */
  readonly pipes: number
  stop(): Promise<void>
}

type RelayLinkAuthentication = Extract<
  RelayControl,
  { t: "auth" | "machine-auth" }
>
type PairingCodeControl = Extract<RelayControl, { t: "code" }>

export type SealedPipeFactory = (carrier: Pick<Parameters<typeof openSealedDoor>[0], "send" | "close" | "buffered" | "headers">) => SealedDoor

const createRelayLink = (options: {
  scope: DaemonScope
  relayUrl?: string
  authentication: RelayLinkAuthentication
  /** The arm's door behind an authenticated sealed pipe. */
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
  log?: RelayLinkLog
  /** This endpoint's seal key; without one, a phone's pipe is closed
   *  unopened. Each pipe rides the socket under its own id. */
  sealKey?: SealKey
  openSealedPipe?: SealedPipeFactory
  subtle?: SubtleCrypto
  /** Authority-specific controls allowed only after a relay greeting. */
  afterHello?: (send: (control: PairingCodeControl) => boolean) => void
  onDisconnected?: () => void
  endpointKind: "home" | "machine"
  disconnectReason: string
  /** How many late pongs the link tolerates before hanging up. */
  missesBeforeDead?: number
}): RelayLink => {
  const missesBeforeDead = options.missesBeforeDead ?? HEARTBEAT_MISSES_BEFORE_DEAD
  const relayUrl = options.relayUrl ?? DEFAULT_RELAY_URL
  const now = options.now ?? Date.now
  const report = reporterOf(options.report)
  const log: RelayLinkLog = options.log ?? daemonLog
  const timers: Timers = options.timers ?? realTimers
  const dial =
    options.dial ??
    ((url: string) => {
      const socket = new WebSocket(url)
      return socket as unknown as LinkSocket
    })

  let wanted = false
  let state: HomeLinkState = "off"
  let socket: LinkSocket | undefined
  let origin: string | undefined
  let since: number | undefined
  /* What the relay said it was, kept while the line is up. */
  let relayFacts: RelayFacts = {}
  let detail: string | undefined
  let failures = 0
  let redial: unknown
  let heartbeat: unknown
  let heartbeatDeadline: ArmedDeadline | undefined
  let heartbeatNonce = 0
  let missed = 0
  /* The typed state (CS-03): why the last attempt failed, when the link
     lost the relay, and whether the relay refused this endpoint for good. */
  let lastReason: ConnectionFailureReason | undefined
  let disconnectedSince: number | undefined
  let terminal: string | undefined
  type Generation = {
    owner: DaemonScope
    pipes: Map<number, SealedDoor>
    requestClose(code: number, reason: string): void
  }
  let generation: Generation | undefined
  let stopped = false
  const scope = options.scope.child(() => {
    stopped = true
    disconnect(1001, "the daemon is stopping")
  })

  const clearRedial = () => {
    if (redial !== undefined) timers.clearTimeout(redial)
    redial = undefined
  }

  const clearHeartbeat = () => {
    if (heartbeat !== undefined) timers.clearTimeout(heartbeat)
    heartbeatDeadline?.release()
    heartbeat = undefined
    heartbeatDeadline = undefined
  }

  const scheduleRedial = () => {
    if (!wanted || terminal !== undefined) return
    clearRedial()
    const wait = RELAY_LINK_LADDER_MS[Math.min(failures, RELAY_LINK_LADDER_MS.length) - 1] ?? RELAY_LINK_LADDER_MS[0]
    redial = timers.setTimeout(() => {
      redial = undefined
      open()
    }, wait)
  }

  const reportCleanup = (what: string) => (error: unknown) =>
    report(`[tend] the relay link's ${what} did not close cleanly: ${error instanceof Error ? error.message : String(error)}`)
  const retire = () => {
    const retiring = generation
    generation = undefined
    if (retiring !== undefined) void retiring.owner.close().catch(reportCleanup("generation"))
  }

  const send = (live: LinkSocket, frame: RelayControl | Uint8Array): boolean => {
    if (!scope.accepting || socket !== live) return false
    try {
      live.send(frame instanceof Uint8Array ? frame : JSON.stringify(frame))
      return true
    } catch {
      return false
    }
  }

  const lose = (live: LinkSocket, failureDetail: string, close: boolean, reason: ConnectionFailureReason = "transport") => {
    if (socket !== live) return
    socket = undefined
    clearHeartbeat()
    missed = 0
    if (close) generation?.requestClose(4408, "relay liveness timed out")
    retire()
    origin = undefined
    since = undefined
    options.onDisconnected?.()
    if (!wanted) {
      state = "off"
      return
    }
    failures += 1
    state = "failed"
    detail = failureDetail
    disconnectedSince ??= now()
    lastReason = terminal === undefined ? reason : "refused"
    scheduleRedial()
  }

  /** Probe the relay now: a ping, and the pong's deadline. */
  const probe = (live: LinkSocket) => {
    if (socket !== live || state !== "connected") return
    heartbeatNonce = heartbeatNonce === Number.MAX_SAFE_INTEGER ? 0 : heartbeatNonce + 1
    const nonce = heartbeatNonce
    if (!send(live, { t: "ping", nonce })) {
      lose(live, "the relay stopped accepting liveness probes", true)
      return
    }
    heartbeatDeadline?.release()
    heartbeatDeadline = armDeadline({ ms: RELAY_LINK_HEARTBEAT_TIMEOUT_MS, timers }, () => {
      heartbeatDeadline = undefined
      if (socket !== live || state !== "connected" || heartbeatNonce !== nonce) return
      missed += 1
      if (missed >= missesBeforeDead) {
        lose(live, "the relay stopped acknowledging liveness", true, "deadline")
        return
      }
      /* Tolerated: say so, and ask again at once rather than in thirty seconds. */
      probe(live)
    })
  }

  const scheduleHeartbeat = (live: LinkSocket) => {
    if (socket !== live || state !== "connected") return
    if (heartbeat !== undefined) timers.clearTimeout(heartbeat)
    heartbeat = timers.setTimeout(() => {
      heartbeat = undefined
      probe(live)
    }, RELAY_LINK_HEARTBEAT_INTERVAL_MS)
  }

  /** The typed state the status carries; `undefined` while off. */
  const connection = (): ConnectionState | undefined => {
    switch (state) {
      case "off":
        return undefined
      case "connected":
        return missed === 0 ? { kind: "connected" } : { kind: "heartbeat-missed", missed, of: missesBeforeDead }
      case "connecting":
        return { kind: "reconnecting", attempt: failures + 1, ...(lastReason === undefined ? {} : { reason: lastReason }) }
      case "failed":
        if (terminal !== undefined || (disconnectedSince !== undefined && now() - disconnectedSince >= RECONNECT_GRACE_MS)) {
          return { kind: "exhausted", attempts: Math.max(1, failures) }
        }
        return { kind: "reconnect-failed", attempt: Math.max(1, failures), reason: lastReason ?? "transport" }
    }
  }

  /** A phone opened a pipe on this endpoint: a sealed door answers it
   *  through the same arm door, its frames riding the socket as chunks
   *  under the pipe's id. Without a key the pipe is closed unopened — and
   *  the phone is told why, in the seal's own refusal, rather than being
   *  left to read a plain close as the home hanging up. */
  const openPipe = (live: LinkSocket, id: number) => {
    if (options.sealKey === undefined && options.openSealedPipe === undefined) {
      send(live, { t: "pipe-close", id, code: SEAL_REFUSED_CODE, reason: "this door has no key" })
      return
    }
    const current = generation
    if (current === undefined) return
    const pipes = current.pipes
    const previous = pipes.get(id)
    pipes.delete(id)
    void previous?.close().catch(reportCleanup(`pipe ${String(id)}`))
    const mine = new Map<number, SealedDoor>()
    let pipeClosed = false
    const carrier: Parameters<SealedPipeFactory>[0] = {
      send: (bytes) => send(live, encodeChunk(id, bytes)),
      close: (code, reason) => {
        if (pipeClosed || (mine.size > 0 && pipes.get(id) !== mine.get(id))) return
        pipeClosed = true
        if (pipes.get(id) === mine.get(id)) pipes.delete(id)
        send(live, { t: "pipe-close", id, code, reason })
      },
      buffered: () => live.bufferedAmount,
      headers: {
        "x-forwarded-proto": "https",
        ...(origin === undefined ? {} : { "x-forwarded-host": new URL(origin).host }),
      },
    }
    const door = options.openSealedPipe === undefined ? openSealedDoor({
      scope: current.owner,
      key: options.sealKey!,
      ...(options.subtle === undefined ? {} : { subtle: options.subtle }),
      answer: options.answer,
      ...carrier,
      timers, now, report,
    }) : options.openSealedPipe(carrier)
    if (pipeClosed) return
    mine.set(id, door)
    pipes.set(id, door)
  }

  const open = () => {
    if (stopped || !scope.accepting || !wanted || socket !== undefined) return
    state = "connecting"
    let live: LinkSocket
    try {
      live = dial(relayUrl)
    } catch (error) {
      failures += 1
      state = "failed"
      detail = error instanceof Error ? error.message : String(error)
      scheduleRedial()
      return
    }
    socket = live
    const closed = Promise.withResolvers<void>()
    let closingSocket = false
    const requestClose = (code: number, reason: string) => {
      if (closingSocket) return
      closingSocket = true
      try { live.close(code, reason) }
      catch (error) { closed.reject(error) }
    }
    const owner = scope.child(() => requestClose(1001, "the relay link is retiring"))
    const current: Generation = {
      owner, requestClose, pipes: new Map(),
    }
    generation = current
    /* The greeting has a deadline: a socket that opens into a hop that
       never answers used to read "connecting" forever. */
    /* Why this side is closing the socket, for the close event that follows:
       a close may land before the closer's own `lose` runs. */
    let closingFor: ConnectionFailureReason | undefined
    const greeting = armDeadline({ ms: RELAY_LINK_HELLO_DEADLINE_MS, timers }, () => {
      if (socket !== live || state !== "connecting") return
      /* Close under the liveness code first: losing the socket retires its
         generation, whose own close would otherwise say "retiring". */
      closingFor = "deadline"
      requestClose(4408, "the relay did not greet in time")
      report(`[tend ${options.endpointKind}] the relay did not greet in time`)
      lose(live, "the relay did not greet in time", false, "deadline")
    })
    owner.own(async () => {
      try { await closed.promise }
      finally {
        greeting.release()
        live.removeEventListener?.("open", onOpen)
        live.removeEventListener?.("message", onMessage)
        live.removeEventListener?.("error", onError)
        live.removeEventListener?.("close", onClose)
        const doors = [...current.pipes.values()]
        current.pipes.clear()
        const outcomes = await Promise.allSettled(doors.map(door => door.close()))
        const failures = outcomes.filter((outcome): outcome is PromiseRejectedResult => outcome.status === "rejected")
        if (failures.length > 0) throw new AggregateError(failures.map(outcome => outcome.reason), "The relay pipes did not close cleanly.")
      }
    })
    live.binaryType = "arraybuffer"
    const onOpen = () => {
      if (!scope.accepting || socket !== live) return
      live.send(JSON.stringify(options.authentication))
    }
    const onMessage = (event: { data: unknown }) => {
      if (!scope.accepting || socket !== live) return
      if (typeof event.data === "string") {
        const control = parseControl(event.data)
        if (control === undefined) return
        switch (control.t) {
          case "hello":
            greeting.release()
            origin = control.origin
            relayFacts = relayFactsOf(control)
            log.info(relayLinkUpLine(relayUrl, relayFacts))
            state = "connected"
            since = now()
            failures = 0
            missed = 0
            detail = undefined
            lastReason = undefined
            disconnectedSince = undefined
            options.afterHello?.((next) => send(live, next))
            scheduleHeartbeat(live)
            return
          case "pong":
            if (
              heartbeatDeadline === undefined ||
              !Number.isSafeInteger(control.nonce) ||
              control.nonce !== heartbeatNonce
            ) return
            heartbeatDeadline.release()
            heartbeatDeadline = undefined
            missed = 0
            scheduleHeartbeat(live)
            return
          case "pipe-open":
            if (typeof control.id === "number") openPipe(live, control.id)
            return
          case "pipe-close": {
            const door = current.pipes.get(control.id)
            current.pipes.delete(control.id)
            void door?.close().catch(reportCleanup(`pipe ${String(control.id)}`))
            return
          }
          case "refused":
            /* Terminal: the relay will say the same thing on every dial
               until the credential or the generation changes. The close
               that follows lands in `failed` with no redial; `connect()`
               — a person's hand, a new relay, a rotation — starts over. */
            detail = control.reason
            terminal = control.reason
            report(
              `[tend ${options.endpointKind}] the relay refused this ${options.endpointKind}: ${control.reason}`,
            )
            return
          default:
            return
        }
      }
      /* A binary frame is a pipe's: the phone's sealed bytes. */
      const bytes =
        event.data instanceof ArrayBuffer
          ? new Uint8Array(event.data)
          : event.data instanceof Uint8Array
            ? event.data
            : undefined
      if (bytes === undefined) return
      const chunk = decodeChunk(bytes)
      if (chunk === undefined) return
      current.pipes.get(chunk.id)?.receive(chunk.data)
    }
    const onError = () => {
      /* close follows; nothing to say twice. */
    }
    const onClose = (event: { code: number; reason: string }) => {
      closingSocket = true
      closed.resolve()
      greeting.release()
      lose(
        live,
        detail ?? (event.reason.length > 0 ? event.reason : `the relay closed (${event.code})`),
        false,
        closingFor ?? "transport",
      )
    }
    live.addEventListener("open", onOpen)
    live.addEventListener("message", onMessage)
    live.addEventListener("error", onError)
    live.addEventListener("close", onClose)
  }

  const disconnect = (code: number, reason: string) => {
    wanted = false
    clearRedial()
    clearHeartbeat()
    socket = undefined
    origin = undefined
    since = undefined
    missed = 0
    terminal = undefined
    lastReason = undefined
    disconnectedSince = undefined
    state = "off"
    options.onDisconnected?.()
    generation?.requestClose(code, reason)
    retire()
  }

  return {
    get pipes() {
      return generation?.pipes.size ?? 0
    },
    status: () => ({
      state,
      ...(state === "off" ? {} : { connection: connection() }),
      ...(since === undefined || state !== "connected" ? {} : { since: new Date(since).toISOString() }),
      url: state === "connected" ? (origin ?? null) : null,
      relay: relayUrl,
      ...(state !== "connected" || relayFacts.build === undefined ? {} : { relayBuild: relayFacts.build }),
      ...(state !== "connected" || relayFacts.doors === undefined ? {} : { relayDoors: relayFacts.doors }),
      ...(detail === undefined || state === "connected" ? {} : { detail }),
    }),
    connect: () => {
      if (stopped || !scope.accepting) return
      if (wanted && terminal === undefined) return
      wanted = true
      failures = 0
      terminal = undefined
      lastReason = undefined
      disconnectedSince = undefined
      open()
    },
    disconnect: () => disconnect(1000, options.disconnectReason),
    rearm: () => {
      if (stopped || !scope.accepting || !wanted || terminal !== undefined) return
      if (socket === undefined) {
        failures = 0
        clearRedial()
        open()
        return
      }
      if (state === "connected") {
        if (heartbeat !== undefined) timers.clearTimeout(heartbeat)
        heartbeat = undefined
        probe(socket)
      }
    },
    stop: () => scope.close(),
  }
}

export type LegacyHomeLinkIdentity = {
  readonly id: string
  readonly secret: string
}

export type LegacyHomeRelayLink = RelayLink & {
  setCode(digest: string | null, expiresAt?: number): void
}

/** The legacy adapter alone can advertise a pairing code. */
export const createLegacyHomeRelayLink = (options: {
  scope: DaemonScope
  relayUrl?: string
  identity: LegacyHomeLinkIdentity
  answer: (request: Request) => Promise<Response>
  dial?: (url: string) => LinkSocket
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
  log?: RelayLinkLog
  sealKey?: SealKey
  subtle?: SubtleCrypto
}): LegacyHomeRelayLink => {
  let codeDigest: string | null = null
  let codeExpiresAt: number | undefined
  let sendConnected: ((control: PairingCodeControl) => boolean) | undefined
  const tellCode = (): void => {
    sendConnected?.({
      t: "code",
      digest: codeDigest,
      ...(codeDigest === null || codeExpiresAt === undefined
        ? {}
        : { expiresAt: codeExpiresAt }),
    })
  }
  const link = createRelayLink({
    scope: options.scope,
    ...(options.relayUrl === undefined ? {} : { relayUrl: options.relayUrl }),
    authentication: {
      t: "auth",
      hostId: options.identity.id,
      secret: options.identity.secret,
    },
    endpointKind: "home",
    disconnectReason: "the phone gateway is off",
    answer: options.answer,
    ...(options.dial === undefined ? {} : { dial: options.dial }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.report === undefined ? {} : { report: options.report }),
    ...(options.log === undefined ? {} : { log: options.log }),
    ...(options.sealKey === undefined ? {} : { sealKey: options.sealKey }),
    ...(options.subtle === undefined ? {} : { subtle: options.subtle }),
    afterHello: (send) => {
      sendConnected = send
      tellCode()
    },
    onDisconnected: () => {
      sendConnected = undefined
    },
  })
  return {
    ...link,
    /* A spread copies a getter's value, not the getter; the count is live. */
    get pipes() {
      return link.pipes
    },
    setCode: (digest, expiresAt) => {
      codeDigest = digest
      codeExpiresAt = digest === null ? undefined : expiresAt
      tellCode()
    },
  }
}

export type MachineLinkIdentity = {
  readonly installationId: string
  readonly machineRouteId: string
  readonly generation: number
  readonly secret: string
}

export type MachineLink = RelayLink

/** The machine adapter structurally has no pairing-code control. */
export const createMachineLink = (options: {
  scope: DaemonScope
  relayUrl?: string
  identity: MachineLinkIdentity
  answer: (request: Request) => Promise<Response>
  openSealedPipe?: SealedPipeFactory
  dial?: (url: string) => LinkSocket
  timers?: Timers
  now?: () => number
  report?: (message: string) => void
  log?: RelayLinkLog
}): MachineLink =>
  createRelayLink({
    scope: options.scope,
    ...(options.relayUrl === undefined ? {} : { relayUrl: options.relayUrl }),
    authentication: {
      t: "machine-auth",
      installationId: options.identity.installationId,
      machineRouteId: options.identity.machineRouteId,
      generation: options.identity.generation,
      secret: options.identity.secret,
    },
    endpointKind: "machine",
    disconnectReason: "the machine link is off",
    answer: options.answer,
    ...(options.openSealedPipe === undefined ? {} : { openSealedPipe: options.openSealedPipe }),
    ...(options.dial === undefined ? {} : { dial: options.dial }),
    ...(options.timers === undefined ? {} : { timers: options.timers }),
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.report === undefined ? {} : { report: options.report }),
    ...(options.log === undefined ? {} : { log: options.log }),
  })

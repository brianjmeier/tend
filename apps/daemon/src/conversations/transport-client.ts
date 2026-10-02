/**
 * The transport driver (SDK-03): one agent program's child, spoken to in
 * Tend's own verbs and heard in Tend's own events. It owns what the ticket
 * says the daemon owns — the command ids, the deadlines, the memo's bound,
 * the probe, the correlation of `accepted`/`refused` with the request that
 * earned it — and hands the transport nothing but a frame and a memo.
 *
 * The transport is pure, so every consequence of what it says is decided
 * here: a mode no program declared is refused before a byte is written; a
 * decode that throws, or a memo that outgrows its bound, retires the child
 * speakably rather than limping on a fold that lost its footing; a request
 * the program never acknowledges is a refusal in the program's own words at
 * probe time, where an adapter that forgot to echo its command id is cheap
 * to diagnose; a `reply` the transport hands back beside a frame's events
 * is written to the child at once, unread.
 *
 * Time is injected (`timers` and `now`), as it is in the child owner beneath.
 */

import { Effect } from "effect"
import type { ChildTransport, ConversationEvent, ConversationRequest, LaunchSkills, ProbeRequest, PromptDisposition } from "../../../../packages/tend/src/index"
import { reporterOf } from "../runtime/report"
import { realTimers } from "../runtime/timers"
import { clockOf, DRAIN_BOUND_MS, drainedExit, ProgramRefusal, spawnChild, type ChildExit, type ChildOptions, type ChildSpawn } from "./child"
import { decodeConversationEvent } from "./conversation-event"
import { createFanout, ReplayRefusal } from "./fanout"
import { CONVERSATION_PROBE_TIMEOUT_MS, CONVERSATION_PROMPT_TIMEOUT_MS } from "./timeouts"

export { ProgramRefusal } from "./child"

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
/** The memo is a decode aid, not a ledger. Starting bound, revisited once a
 *  real adapter has weighed one. */
export const MEMO_BOUND_BYTES = 256 * 1024
/** Weighing the memo is a serialisation of the whole fold, and the pi path
 *  decodes one frame per streamed token — so the bound is checked on a
 *  cadence, not per frame: the first frame (an unserialisable memo is
 *  refused at the probe, where it is cheapest), every `settled` (the turn
 *  boundary, where a memo that grew all turn is caught), and every this-many
 *  frames between, so a memo running away inside one long turn is caught
 *  within a bounded number of frames. */
export const MEMO_WEIGH_EVERY_FRAMES = 64
/** How many malformed events one incarnation diagnoses before falling silent. */
export const MALFORMED_EVENT_REPORTS = 20

/** How one request Tend sent ended: the program's own sentence on refusal.
 *  `untaken` marks a refusal that provably left the program without the
 *  request — nothing was written (an undeclared mode, an exited or stopping
 *  child, an encode that threw, a cancel before the first byte), or the
 *  program itself answered no. A refusal without it (a deadline, a cancel
 *  or an exit after the frames went out) cannot say what the program took.
 *  `understood` marks only the program's own no, spoken after it described
 *  itself in answer to this request (a `described` carrying this request's
 *  command id, or volunteered, read after the request was written and
 *  before its no): it heard the request in the transport's terms and
 *  declined it for a reason of its own. The daemon never mints it. */
export type CommandOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "accepted"; readonly disposition: PromptDisposition }
  | { readonly kind: "refused"; readonly message: string; readonly untaken?: true; readonly understood?: true }

/** A refusal the program provably never took. */
const untaken = (message: string): CommandOutcome => ({ kind: "refused", message, untaken: true })

/** The program's answer to one request, as its waiter hears it: how it took
 *  a prompt when it said, its own no as understood once it described itself. */
const outcomeOf = (event: Extract<ConversationEvent, { kind: "accepted" | "refused" }>, isDescribed: boolean): CommandOutcome => {
  if (event.kind === "accepted") return "disposition" in event ? { kind: "accepted", disposition: event.disposition } : { kind: "accepted" }
  if (isDescribed) return { kind: "refused", message: event.message, untaken: true, understood: true }
  return untaken(event.message)
}

/** One frame the child wrote, with what the transport made of it — the
 *  events in order, after the driver took the outcomes it was waiting on.
 *  The daemon-minted exit arrives with no frame. */
export type DecodedFrame = {
  readonly frame?: unknown
  readonly events: readonly ConversationEvent[]
}

/** An internal caller's cancellation: aborting settles this one request
 *  refused and writes no provider command. It is not the author SDK's. */
export type TransportSendOptions = { timeoutMs?: number; signal?: AbortSignal }

export type TransportClient = {
  /** Encode, write, and resolve on the program's `accepted` or `refused` —
   *  or on the deadline, the exit, or a mode no program declared. Never
   *  rejects: a refusal is an answer. */
  send(request: ConversationRequest, options?: TransportSendOptions): Promise<CommandOutcome>
  /** `send`, with the command id the request rides — for a caller that
   *  correlates the program's answer to it (a `history` page) itself. */
  request(request: ConversationRequest, options?: TransportSendOptions): { readonly commandId: string; readonly outcome: Promise<CommandOutcome> }
  /** Fan-out of every decoded event, in order. Events before the first
   *  subscriber replay to it whole. Answers a disposer. */
  events(listener: (event: ConversationEvent) => void): () => void
  /** Fan-out of every frame with its events, one call per frame, in order —
   *  for an owner that folds the events and still relays the frame. Shares
   *  `events`' replay: the first subscriber of either drains it. */
  decoded(listener: (decoded: DecodedFrame) => void): () => void
  /** Resolves exactly once, however the child ends. */
  readonly exited: Promise<ChildExit>
  kill(): void
  /** Joined resource cleanup, distinct from the immediate death notification. */
  readonly closed: Promise<void>
  close(): Promise<void>
}

export type TransportClientOptions = ChildOptions & {
  transport: ChildTransport
  /** The record's last `{kind:"resume"}`, exactly as `command` was handed
   *  it: passed to every `encode` beside the memo, for a program whose
   *  requests name the ids it minted. */
  resume?: unknown
  /** The skills the launch carries, for a transport that hands them to its program over the wire. */
  skills?: LaunchSkills
  probeTimeoutMs?: number
  requestTimeoutMs?: number
  memoBoundBytes?: number
}

const seconds = (ms: number) => String(Math.round(ms / 1000))

const encodedBytesOf = (memo: unknown): number => {
  const text = JSON.stringify(memo)
  return text === undefined ? 0 : Buffer.byteLength(text)
}

/**
 * Spawns the child and probes it before answering: every entry in
 * `transport.probe` must be accepted, or the child is killed and the
 * refusal names what happened in the program's own words. A resolved
 * promise is a usable program.
 */
export const spawnTransport = async (spawn: ChildSpawn, options: TransportClientOptions): Promise<TransportClient> => {
  const { transport } = options
  const report = reporterOf(options.report)
  const timers = options.timers ?? realTimers
  const clock = clockOf(timers, options.now)
  const drainBoundMs = options.drainBoundMs ?? DRAIN_BOUND_MS
  const memoBound = options.memoBoundBytes ?? MEMO_BOUND_BYTES
  const modes = new Set((transport.modes ?? []).map(mode => mode.id))
  /** Each request awaiting its answer; `described` is whether the program
   *  has described itself since the request was written, as the frames were
   *  read — never as a later reader finds it. */
  const waiters = new Map<string, { kind: string; described: boolean; resolve(outcome: CommandOutcome): void }>()
  const fanout = createFanout<DecodedFrame>(options.replayBudget)
  let commandCounter = 0
  let exitSettled = false
  /** The daemon's own reason for the exit it is about to mint, if it caused one. */
  let fault: string | undefined
  let replayRefusal: ReplayRefusal | undefined
  /** A reason the adapter decoded before the pipe closed. */
  let adapterReason: string | undefined
  let memo: unknown = transport.memo0
  /** Frames decoded since the memo was last weighed; the first frame weighs. */
  let framesSinceWeigh = MEMO_WEIGH_EVERY_FRAMES

  const settleWaiters = (message: string) => {
    for (const waiter of waiters.values()) waiter.resolve({ kind: "refused", message })
    waiters.clear()
  }
  const scope = options.scope.child(() => { settleWaiters("The agent program is stopping.") })
  const child = await spawnChild(spawn, { ...options, scope, timers })

  const dispatch = fanout.push
  let malformedReports = 0
  const checkedEvent = (spoken: unknown): ConversationEvent | undefined => {
    try {
      return decodeConversationEvent(spoken, "event", (detail) => { throw new Error(detail) })
    } catch (error) {
      /* Diagnosed at a bounded volume: an adapter that gets one shape wrong
         gets it wrong on every frame of a long turn. */
      if (malformedReports < MALFORMED_EVENT_REPORTS) {
        malformedReports += 1
        const kind = typeof spoken === "object" && spoken !== null && typeof (spoken as { kind?: unknown }).kind === "string" ? (spoken as { kind: string }).kind : "?"
        report(`[tend] The agent program's transport produced a malformed "${kind}" event; it was dropped: ${error instanceof Error ? error.message : String(error)}`)
      }
      return undefined
    }
  }
  const retire = (reason: string, error?: unknown) => {
    if (fault !== undefined) return
    fault = reason
    report(`[tend] ${reason}`, error)
    child.kill()
  }
  child.exited.then(exit => {
    exitSettled = true
    settleWaiters(`The agent program exited (${String(exit.code)}) before answering.`)
  }, () => {
    exitSettled = true
    settleWaiters("The agent program's exit could not be observed.")
  })
  child.ended.then(exit => {
    const reason = fault ?? adapterReason ?? (exit.code !== 0 && exit.stderrTail !== "" ? exit.stderrTail.slice(-300) : undefined)
    dispatch({ events: [{ kind: "exited", code: exit.code, ...(reason === undefined ? {} : { reason }) }] })
  }, () => {
    dispatch({ events: [{ kind: "exited", code: null, reason: fault ?? "The agent program's exit could not be observed." }] })
  })

  const request = (request: ConversationRequest, sendOptions?: TransportSendOptions): { commandId: string; outcome: Promise<CommandOutcome> } => {
    const commandId = `tend-cmd-${String(commandCounter += 1)}`
    return { commandId, outcome: sendAs(commandId, request, sendOptions) }
  }
  const send = (request: ConversationRequest, sendOptions?: TransportSendOptions): Promise<CommandOutcome> =>
    sendAs(`tend-cmd-${String(commandCounter += 1)}`, request, sendOptions)
  const sendAs = (commandId: string, request: ConversationRequest, sendOptions?: TransportSendOptions): Promise<CommandOutcome> => {
    const kind = request.kind === "probe" ? request.probe.kind : request.kind
    const signal = sendOptions?.signal
    if (request.kind === "prompt" && request.mode !== undefined && !modes.has(request.mode)) {
      return Promise.resolve(untaken(`The agent program declares no delivery mode "${request.mode}".`))
    }
    if (exitSettled) return Promise.resolve(untaken("The agent program has exited."))
    if (!scope.accepting) return Promise.resolve(untaken("The agent program is stopping."))
    if (signal?.aborted === true) {
      return Promise.resolve(untaken(`The ${kind} request was cancelled before it was sent.`))
    }
    let frames: readonly unknown[]
    /* The memo rides into `encode` as data: the adapter reads what its own
       `decode` learned (a thread id, a running turn) and writes nothing. */
    try { frames = transport.encode(request, { commandId, memo, ...(options.resume === undefined ? {} : { resume: options.resume }), ...(options.skills === undefined ? {} : { skills: options.skills }) }) }
    catch (error) {
      const message = `The agent program's transport could not encode "${kind}": ${error instanceof Error ? error.message : String(error)}`
      report(`[tend] ${message}`, error)
      return Promise.resolve(untaken(message))
    }
    /* Encode is foreign code: a signal that fired under it must win before a
       zero-frame acceptance or any byte of a longer frame sequence. */
    if (signal?.aborted) {
      return Promise.resolve(untaken(`The ${kind} request was cancelled before it was sent.`))
    }
    if (frames.length === 0) return Promise.resolve({ kind: "accepted" })
    const answer = Promise.withResolvers<CommandOutcome>()
    const requestScope = scope.child()
    let settled = false
    let onAbort: (() => void) | undefined
    const detachAbort = () => {
      if (onAbort !== undefined && signal !== undefined) signal.removeEventListener("abort", onAbort)
      onAbort = undefined
    }
    const settle = (outcome: CommandOutcome) => {
      if (settled) return
      settled = true
      waiters.delete(commandId)
      detachAbort()
      answer.resolve(outcome)
      void requestScope.close().catch((error: unknown) => report(`[tend] the owner of request "${commandId}" did not close cleanly:`, error))
    }
    waiters.set(commandId, { kind, described: false, resolve: settle })
    const timeoutMs = sendOptions?.timeoutMs ?? options.requestTimeoutMs ??
      (request.kind === "prompt" ? CONVERSATION_PROMPT_TIMEOUT_MS : DEFAULT_REQUEST_TIMEOUT_MS)
    requestScope.runFork(Effect.withClock(clock)(Effect.zipRight(Effect.sleep(timeoutMs), Effect.sync(() => {
      settle({ kind: "refused", message: `The agent program did not acknowledge "${kind}" within ${seconds(timeoutMs)} seconds.` })
    }))))
    if (signal !== undefined) {
      onAbort = () => { settle({ kind: "refused", message: `The ${kind} request was cancelled.` }) }
      signal.addEventListener("abort", onAbort, { once: true })
      /* The listener may have been added after the signal already fired:
         settle here so a cancelled request never writes a byte. */
      if (signal.aborted) {
        settle(untaken(`The ${kind} request was cancelled before it was sent.`))
        return answer.promise
      }
    }
    for (const frame of frames) {
      /* A test's child write can reenter and abort synchronously; a real
         child's stdin write cannot. Either way a cancel that has already
         won stops the rest of this request's frames and settles only it. */
      if (signal?.aborted) break
      child.write(frame)
    }
    return answer.promise
  }

  const client: TransportClient = {
    send,
    request,
    events: listener => {
      if (replayRefusal !== undefined) throw replayRefusal
      if (!scope.accepting) return () => {}
      return fanout.subscribe(decoded => { for (const event of decoded.events) listener(event) })
    },
    decoded: listener => {
      if (replayRefusal !== undefined) throw replayRefusal
      if (!scope.accepting) return () => {}
      return fanout.subscribe(listener)
    },
    exited: child.exited,
    closed: child.closed,
    kill: child.kill,
    close: () => scope.close(),
  }

  const probeOne = async (probe: ProbeRequest): Promise<void> => {
    const outcome = await Promise.race([
      send({ kind: "probe", probe }, { timeoutMs: options.probeTimeoutMs ?? CONVERSATION_PROBE_TIMEOUT_MS }),
      child.exited.then(exit => ({ kind: "exited" as const, exit }), () => ({ kind: "exited" as const, exit: { code: null, stderrTail: "" } })),
    ])
    if (fault !== undefined) throw new ProgramRefusal(fault)
    if (outcome.kind === "exited" || exitSettled) {
      /* The refusal speaks the program's last words, which may still be in
         the pipe when the exit is observed: wait for the drain, bounded. */
      const observed = outcome.kind === "exited" ? outcome.exit : await child.exited.catch(() => ({ code: null, stderrTail: "" }))
      const exit = await drainedExit(child, observed, { timers, drainBoundMs })
      throw new ProgramRefusal(`The agent program exited (${String(exit.code)}) before it could be probed.` +
        (exit.stderrTail === "" ? "" : ` It said: ${exit.stderrTail.slice(-300)}`))
    }
    /* Told apart by what the program said, never by which program it is: one
       that described itself in answer to this probe and then answered no
       understood the probe and declined it (a session it could not load), so
       the refusal is its own sentence alone. One that answered no without
       describing itself to this probe — before it ever did, or to a later
       probe after an earlier one described it — never answered at all, or
       was refused by the daemon (an encode that threw, a stopping scope),
       does not speak the transport as far as this probe can tell. */
    if (outcome.kind === "refused") throw new ProgramRefusal(outcome.understood === true
      ? outcome.message
      : `This agent program does not speak the transport Tend requires ("${probe.kind}" refused: ${outcome.message}).`)
  }
  try {
    child.frames(frame => {
      if (fault !== undefined) return
      let decoded: ReturnType<ChildTransport["decode"]>
      try { decoded = transport.decode(frame, memo, options.resume === undefined ? {} : { resume: options.resume }) }
      catch (error) {
        retire(`The agent program's transport could not decode a frame; the program was retired: ${error instanceof Error ? error.message : String(error)}`, error)
        return
      }
      memo = decoded.memo
      const replies = decoded.reply ?? []
      for (const reply of replies) {
        try { child.write(reply) }
        catch (error) {
          retire("The agent program's transport could not write its reply to the program; the program was retired.", error)
          return
        }
      }
      framesSinceWeigh += 1
      if (framesSinceWeigh >= MEMO_WEIGH_EVERY_FRAMES || decoded.events.some(event => event.kind === "settled")) {
        framesSinceWeigh = 0
        let weight: number
        try { weight = encodedBytesOf(memo) }
        catch (error) {
          retire("The agent program's transport kept a memo Tend cannot bound (it does not serialise); the program was retired.", error)
          return
        }
        if (weight > memoBound) {
          retire(`The agent program's transport kept a memo of ${String(weight)} bytes, past the ${String(memoBound)}-byte bound; the program was retired.`)
          return
        }
      }
      const events: ConversationEvent[] = []
      for (const spoken of decoded.events) {
        /* The seam: an event the SDK does not publish — an excess key, a role
           the reading vocabulary lacks — is one adapter bug, dropped with its
           diagnosis, never a dead conversation at the renderer's exact decoder. */
        const event = checkedEvent(spoken)
        if (event !== undefined) {
          /* Recorded as the frame is read, so a request's answer carries
             what the program had said before it — however many frames the
             chunk held when the awaiting caller resumes. */
          if (event.kind === "described") {
            for (const [id, waiter] of waiters) if (event.commandId === undefined || event.commandId === id) waiter.described = true
          }
          if (event.kind === "accepted" || event.kind === "refused") {
            const waiter = waiters.get(event.commandId)
            if (waiter === undefined) {
              /* An uncorrelated outcome falls through as an event: the program
                 answering an id nobody asked with is a fact worth seeing. */
              events.push(event)
            } else {
              waiters.delete(event.commandId)
              waiter.resolve(outcomeOf(event, waiter.described))
            }
          } else if (event.kind === "exited") {
            /* The daemon mints the exit from what it observed; the adapter may
               only lend it a reason. */
            adapterReason = event.reason ?? adapterReason
          } else {
            events.push(event)
          }
        }
      }
      const refusal = dispatch({ frame, events })
      if (refusal === undefined) return
      replayRefusal = refusal
      settleWaiters(refusal.message)
      retire(`The agent program's transport exceeded its replay buffer: ${refusal.message}`, refusal)
    })
    for (const probe of transport.probe) await probeOne(probe)
    if (replayRefusal !== undefined) throw new ProgramRefusal(replayRefusal.message)
    return client
  } catch (error) {
    try { await client.close() }
    catch (cleanup) { throw new AggregateError([error, cleanup], "The agent program's startup and cleanup failed.") }
    if (error instanceof ReplayRefusal) throw new ProgramRefusal(error.message)
    throw error
  }
}


import { Effect } from "effect"
import type { ChildTransport, ConversationEvent, ConversationRequest, LaunchSkills, ProbeRequest, PromptDisposition } from "../../../../packages/tend/src/index"
import { reporterOf } from "../runtime/report"
import { CHILD_STOP_BOUNDS, clockOf, drainedExit, ProgramRefusal, spawnChild, type ChildExit, type ChildOptions, type ChildSpawn } from "./child"
import { decodeConversationEvent } from "./conversation-event"
import { createFanout, ReplayRefusal } from "./fanout"
import { CONVERSATION_PROBE_TIMEOUT_MS, CONVERSATION_PROMPT_TIMEOUT_MS } from "./timeouts"

export { ProgramRefusal } from "./child"

export const DEFAULT_REQUEST_TIMEOUT_MS = 30_000
export const MEMO_BOUND_BYTES = 256 * 1024
export const MEMO_WEIGH_EVERY_FRAMES = 64
export const MALFORMED_EVENT_REPORTS = 20

export type CommandOutcome =
  | { readonly kind: "accepted" }
  | { readonly kind: "accepted"; readonly disposition: PromptDisposition }
  | { readonly kind: "withdrawn"; readonly messages: readonly string[] }
  | { readonly kind: "refused"; readonly message: string; readonly untaken?: true; readonly understood?: true; readonly busy?: "compacting" | "processing" }

const untaken = (message: string): CommandOutcome => ({ kind: "refused", message, untaken: true })

const outcomeOf = (event: Extract<ConversationEvent, { kind: "accepted" | "refused" }>, isDescribed: boolean): CommandOutcome => {
  if (event.kind === "accepted") return "disposition" in event ? { kind: "accepted", disposition: event.disposition } : { kind: "accepted" }
  const busy = event.busy === undefined ? {} : { busy: event.busy }
  if (isDescribed) return { kind: "refused", message: event.message, untaken: true, understood: true, ...busy }
  return { ...untaken(event.message), ...busy }
}

export type DecodedFrame = {
  readonly frame?: unknown
  readonly events: readonly ConversationEvent[]
}

export type TransportSendOptions = { timeoutMs?: number; signal?: AbortSignal }

export type TransportClient = {
  send(request: ConversationRequest, options?: TransportSendOptions): Promise<CommandOutcome>
  request(request: ConversationRequest, options?: TransportSendOptions): { readonly commandId: string; readonly outcome: Promise<CommandOutcome> }
  events(listener: (event: ConversationEvent) => void): () => void
  decoded(listener: (decoded: DecodedFrame) => void): () => void
  readonly exited: Promise<ChildExit>
  pid(): number | null
  kill(): void
  readonly closed: Promise<void>
  close(): Promise<void>
}

export type TransportClientOptions = ChildOptions & {
  transport: ChildTransport
  resume?: unknown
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

export const spawnTransport = async (spawn: ChildSpawn, options: TransportClientOptions): Promise<TransportClient> => {
  const { transport } = options
  const report = reporterOf(options.report)
  const timers = options.timers
  const clock = clockOf(timers, options.now)
  const memoBound = options.memoBoundBytes ?? MEMO_BOUND_BYTES
  const waiters = new Map<string, { kind: string; described: boolean; resolve(outcome: CommandOutcome): void }>()
  const fanout = createFanout<DecodedFrame>(options.replayBudget)
  let commandCounter = 0
  let exitSettled = false
  let fault: string | undefined
  let replayRefusal: ReplayRefusal | undefined
  let adapterReason: string | undefined
  let memo: unknown = transport.memo0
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
    if (request.kind === "prompt" && request.delivery !== "start" && !transport.deliveries.includes(request.delivery)) {
      return Promise.resolve(untaken(`The agent program does not ${request.delivery} while a turn runs.`))
    }
    if (exitSettled) return Promise.resolve(untaken("The agent program has exited."))
    if (!scope.accepting) return Promise.resolve(untaken("The agent program is stopping."))
    if (signal?.aborted === true) {
      return Promise.resolve(untaken(`The ${kind} request was cancelled before it was sent.`))
    }
    let frames: readonly unknown[]
    try { frames = transport.encode(request, { commandId, memo, ...(options.resume === undefined ? {} : { resume: options.resume }), ...(options.skills === undefined ? {} : { skills: options.skills }) }) }
    catch (error) {
      const message = `The agent program's transport could not encode "${kind}": ${error instanceof Error ? error.message : String(error)}`
      report(`[tend] ${message}`, error)
      return Promise.resolve(untaken(message))
    }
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
      if (signal.aborted) {
        settle(untaken(`The ${kind} request was cancelled before it was sent.`))
        return answer.promise
      }
    }
    for (const frame of frames) {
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
    pid: child.pid,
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
      const observed = outcome.kind === "exited" ? outcome.exit : await child.exited.catch(() => ({ code: null, stderrTail: "" }))
      const exit = await drainedExit(child, observed, { timers, drainBoundMs: CHILD_STOP_BOUNDS.ordinary.drainBoundMs })
      throw new ProgramRefusal(`The agent program exited (${String(exit.code)}) before it could be probed.` +
        (exit.stderrTail === "" ? "" : ` It said: ${exit.stderrTail.slice(-300)}`))
    }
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
        const event = checkedEvent(spoken)
        if (event !== undefined) {
          if (event.kind === "described") {
            for (const [id, waiter] of waiters) if (event.commandId === undefined || event.commandId === id) waiter.described = true
          }
          if (event.kind === "withdrawn") {
            const waiter = waiters.get(event.commandId)
            if (waiter !== undefined) {
              waiters.delete(event.commandId)
              waiter.resolve({ kind: "withdrawn", messages: event.messages })
            }
          } else if (event.kind === "accepted" || event.kind === "refused") {
            const waiter = waiters.get(event.commandId)
            if (waiter === undefined) {
              events.push(event)
            } else {
              waiters.delete(event.commandId)
              waiter.resolve(outcomeOf(event, waiter.described))
            }
          } else if (event.kind === "exited") {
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

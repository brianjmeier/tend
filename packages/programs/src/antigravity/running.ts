import { pathToFileURL } from "node:url"
import type { Json } from "../../../protocol/src/index"
import type { Piped, World } from "../../../world/src/index"
import { answerRefusal, book, notWaiting } from "../asking"
import { FOUR_IMAGES, NO_WORDS, splitInline, withSelection } from "../attachments"
import { fieldsOf, isFields, parsed, textOf, type Fields } from "../fields"
import type {
  AskTaken,
  Delivered,
  Delivery,
  Hook,
  Interrupt,
  ItemRef,
  Launched,
  ProgramEvent,
  ResumeToken,
  Running,
  TakenBack,
} from "../index"
import { lines } from "../lines"
import { eventQueue } from "../queue"
import { rpcOver, type Rpc } from "../rpc"
import { cancelReply, elicitationRaised, interactionRaised, isInteractionRequest, spelledReply, unshownRaised, type Spelling } from "./asks"
import { allowed, isOwnTendTool, question, type Question } from "./hook"
import { following } from "./translate"

type Blocks = { readonly kind: "blocks"; readonly blocks: readonly Fields[] } | { readonly kind: "refused"; readonly why: string }

export const ASK_PATIENCE_MS = 150_000

export const PERMISSION_ASK = "session/request_permission"

export const ELICITATION_ASK = "elicitation/create"

export type Asking = {
  readonly world: World
  readonly hook: Hook
  readonly env: readonly (readonly [string, string])[]
  readonly cwd: string
  readonly runFolder: string
  readonly server: string
}

type Options = { readonly allow: string | null; readonly refuse: string | null }

const optionsOf = (params: Fields): Options => {
  const options = (Array.isArray(params.options) ? params.options : []).map(fieldsOf)
  const of = (kind: string): string | null => {
    const id = options.find((option) => option.kind === kind)?.optionId
    return typeof id === "string" ? id : null
  }
  return { allow: of("allow_once"), refuse: of("reject_once") }
}

const questionOf = (params: Fields, cwd: string): Question | null => {
  if (!isFields(params.toolCall)) return null
  const call = params.toolCall
  const rawInput = isFields(call.rawInput) && Object.keys(call.rawInput).length > 0 ? call.rawInput : fieldsOf(call.args)
  const kind = textOf(call.kind) ?? "other"
  const tool = textOf(call.name) ?? textOf(call.title) ?? kind
  return { tool, kind, input: rawInput as Json, cwd }
}

const selected = (optionId: string): Fields => ({ outcome: { outcome: "selected", optionId } })

const CANCELLED: Fields = { outcome: { outcome: "cancelled" } }

export type Conversation = {
  readonly rpc: Rpc
  running(conversation: string): Running
  opened(token: ResumeToken): void
  end(): void
}

export const conversation = (piped: Piped, launched: Launched, asking: Asking, signal: AbortSignal): Conversation => {
  const { world } = asking
  const rpc = rpcOver(piped.input, { jsonrpc: "2.0" })
  const queue = eventQueue([{ kind: "launched", launched }])
  const pending = new Map<unknown, AbortController>()
  const asks = book<Spelling>()
  const over = new AbortController()
  const follow = following(asking.server)
  let session: string | null = null
  let gone = false
  let prompting: number | null = null
  let compaction: number | null = null
  let compactionOutcome: ProgramEvent | null = null
  let summary = ""
  const summarising = new Set<ItemRef>()
  let early: readonly ProgramEvent[] = []

  const push = (events: readonly ProgramEvent[]): void => queue.push(...events)

  const sendSpelled = async (reply: ReturnType<typeof spelledReply>): Promise<boolean> => {
    if (reply.kind === "invalid") return false
    if (reply.kind === "refuse") return rpc.refuse(reply.rpc, reply.why)
    return rpc.reply(reply.rpc, reply.result)
  }

  const judged = async (asked: Question, timer: AbortController): Promise<boolean> => {
    const handle = world.clock.setTimeout(() => timer.abort(), ASK_PATIENCE_MS)
    try {
      const said = await world.processes.run(
        { program: asking.hook.command, args: asking.hook.args, cwd: asking.runFolder, env: asking.env, stdin: new TextEncoder().encode(question(asked)) },
        timer.signal,
      )
      return !timer.signal.aborted && allowed(said)
    } catch {
      return false
    } finally {
      world.clock.clearTimeout(handle)
    }
  }

  const permission = async (id: unknown, params: Fields): Promise<void> => {
    const ids = Array.isArray(params.options) ? params.options.map((option) => textOf(fieldsOf(option).optionId)) : []
    const invalidOptions = ids.length === 0 || ids.some((value) => !value?.trim()) || new Set(ids).size !== ids.length
    if (session === null || params.sessionId !== session || over.signal.aborted || invalidOptions) {
      await rpc.reply(id, CANCELLED)
      return
    }
    if (isInteractionRequest(params)) {
      const raised = interactionRaised(id, params)
      push([asks.raise(raised.asked, raised.spelling)])
      return
    }
    const { allow, refuse } = optionsOf(params)
    const call = fieldsOf(params.toolCall)
    const toolCallId = textOf(call.toolCallId)
    const rawInput = isFields(call.rawInput) && Object.keys(call.rawInput).length > 0 ? call.rawInput : fieldsOf(call.args)
    if (allow !== null && isOwnTendTool(asking.server, textOf(call.name), textOf(call.kind), rawInput)) {
      await rpc.reply(id, selected(allow))
      return
    }
    const asked = questionOf(params, asking.cwd)
    const decline = (): Fields => {
      if (toolCallId !== null) follow.declined(toolCallId)
      return refuse === null ? CANCELLED : selected(refuse)
    }
    if (refuse === null || allow === null || asked === null) {
      await rpc.reply(id, decline())
      return
    }
    const timer = new AbortController()
    pending.set(id, timer)
    const stop = (): void => timer.abort()
    over.signal.addEventListener("abort", stop, { once: true })
    const yes = await judged(asked, timer)
    over.signal.removeEventListener("abort", stop)
    if (pending.get(id) !== timer) return
    pending.delete(id)
    await rpc.reply(id, yes ? selected(allow) : decline())
  }

  const takenBack = (because: TakenBack): readonly ProgramEvent[] => {
    const open = asks.open()
    for (const held of open) void sendSpelled(cancelReply(held.spelling))
    return asks.backAll(because)
  }

  const cancelAsks = (because: TakenBack): readonly ProgramEvent[] => {
    for (const [id, timer] of [...pending.entries()]) {
      pending.delete(id)
      timer.abort()
      void rpc.reply(id, CANCELLED)
    }
    return takenBack(because)
  }

  const answer = async (id: unknown, method: string, params: Fields): Promise<void> => {
    const unavailable = session === null || over.signal.aborted || (params.sessionId !== undefined && params.sessionId !== session)
    if (method === PERMISSION_ASK) await permission(id, params)
    else if (unavailable) {
      if (method === ELICITATION_ASK) await rpc.reply(id, { action: "cancel" })
      else await rpc.refuse(id, "No active Antigravity session for this request")
    } else if (method === ELICITATION_ASK) {
      const raised = elicitationRaised(id, params)
      push([asks.raise(raised.asked, raised.spelling)])
    } else if (method.startsWith("fs/") || method.startsWith("terminal/")) {
      await rpc.refuse(id, `Tend does not serve ${method}`)
    } else {
      const raised = unshownRaised(id, method)
      push([asks.raise(raised.asked, raised.spelling)])
    }
  }

  const answeredPrompt = (frame: Fields): readonly ProgramEvent[] => {
    if (prompting === null || frame.id !== prompting || Object.hasOwn(frame, "method")) return []
    prompting = null
    const back = cancelAsks("turn-ended")
    if (frame.id === compaction) {
      compaction = null
      const outcome = compactionOutcome
      compactionOutcome = null
      if (outcome !== null) return [...back, outcome]
      if (frame.error !== undefined || fieldsOf(frame.result).stopReason === "cancelled") return [...back, { kind: "compaction-failed" }]
      return [...back, { kind: "context-reset", summary: summary === "" ? null : summary }]
    }
    if (frame.error === undefined) return back
    const error = fieldsOf(frame.error)
    const code = typeof error.code === "number" ? error.code : null
    const message = textOf(error.message) ?? "Antigravity reported an error."
    return [...back, ...follow.failedTurn(code, message)]
  }

  const compacted = (events: readonly ProgramEvent[]): readonly ProgramEvent[] => {
    if (compaction === null) return events
    for (const event of events) {
      if (event.kind === "item-opened" && event.what.kind === "message") summarising.add(event.item)
      if (event.kind === "text-delta" && summarising.has(event.item)) summary += event.text
      if (event.kind === "context-reset" || event.kind === "compaction-failed") compactionOutcome = event
    }
    return events.filter((event) => event.kind === "commands" || event.kind === "asked")
  }

  const heard = (line: string): void => {
    const frame = parsed(line)
    const method = frame === null || typeof frame.method !== "string" ? null : frame.method
    if (frame !== null && method === null) rpc.heard(frame)
    if (frame !== null && method !== null && Object.hasOwn(frame, "id")) void answer(frame.id, method, fieldsOf(frame.params))
    if (session === null) {
      const listed = follow.heard(line).filter((event) => event.kind === "commands")
      if (listed.length > 0) early = listed.slice(-1)
      return
    }
    const events = compacted(follow.heard(line))
    const first = frame === null ? [] : answeredPrompt(frame)
    push([...first, ...events])
  }

  const read = async (): Promise<void> => {
    await (async () => {
      for await (const line of lines(piped.output)) heard(line)
    })().catch(() => null)
    gone = true
    prompting = null
    rpc.end()
    over.abort()
    pending.clear()
    const back = asks.backAll("exited")
    const exit = await piped.group.wait()
    push([...back, { kind: "exited", code: exit.kind === "code" ? exit.code : null }])
    queue.end()
  }

  const end = (): void => {
    over.abort()
    void piped.input.close().catch(() => null)
    void piped.group.kill()
  }

  if (signal.aborted) end()
  signal.addEventListener("abort", end, { once: true })
  void read()

  const blocks = (delivery: Delivery): Blocks => {
    const split = splitInline(delivery.attachments, FOUR_IMAGES)
    if (split.kind === "refused") return split
    const images = split.images.map((image) => ({ type: "image", data: image.base64, mimeType: image.mimeType }))
    const links = split.others.map((file) => ({ type: "resource_link", uri: pathToFileURL(file.path).href, name: file.name, mimeType: file.mimeType, size: file.sizeBytes }))
    const words = withSelection(delivery.text === "" && images.length + links.length > 0 ? NO_WORDS : delivery.text, delivery.pointed)
    return { kind: "blocks", blocks: [...(words === "" ? [] : [{ type: "text", text: words }]), ...images, ...links] }
  }

  const running = (conversationId: string): Running => ({
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode !== "prompt") return { kind: "unsupported", mode: delivery.mode }
      if (prompting !== null) return { kind: "busy" }
      const made = blocks(delivery)
      if (made.kind === "refused") return made
      follow.turnStarted()
      const asked = rpc.request("session/prompt", { sessionId: conversationId, prompt: made.blocks })
      prompting = asked.id
      push([{ kind: "turn-started" }])
      if (await asked.sent) return { kind: "taken" }
      if (prompting === asked.id) prompting = null
      return { kind: "gone" }
    },
    events: () => queue.events(),
    compact: async (keep): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (prompting !== null) return { kind: "busy" }
      follow.turnStarted()
      const note = keep === null || keep.trim() === "" ? "" : ` ${keep.trim()}`
      const asked = rpc.request("session/prompt", { sessionId: conversationId, prompt: [{ type: "text", text: `/compact${note}` }] })
      prompting = asked.id
      compaction = asked.id
      compactionOutcome = null
      summary = ""
      summarising.clear()
      push([{ kind: "compacting" }])
      if (await asked.sent) return { kind: "taken" }
      if (prompting === asked.id) prompting = null
      if (compaction === asked.id) compaction = null
      return { kind: "gone" }
    },
    stop: async (): Promise<Interrupt> => {
      if (gone || prompting === null) return { kind: "nothing-running" }
      const sent = await rpc.notify("session/cancel", { sessionId: conversationId })
      push(cancelAsks("stopped"))
      return sent ? { kind: "accepted" } : { kind: "nothing-running" }
    },
    answer: async (id, given): Promise<AskTaken> => {
      const held = asks.held(id)
      if (held === null || gone) return notWaiting("Antigravity", id)
      const wrong = answerRefusal(held.asked, given)
      if (wrong !== null) return { kind: "refused", why: wrong }
      const reply = spelledReply(held.spelling, given)
      if (reply.kind === "invalid") return { kind: "refused", why: reply.why }
      asks.answered(id)
      return (await sendSpelled(reply)) ? { kind: "taken" } : notWaiting("Antigravity", id)
    },
  })

  const opened = (token: ResumeToken): void => {
    session = token
    push([{ kind: "resumable", token }, ...early])
    early = []
  }

  return { rpc, running, opened, end }
}

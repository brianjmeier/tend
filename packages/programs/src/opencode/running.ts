import type { Json } from "../../../protocol/src/index"
import type { Piped, World } from "../../../world/src/index"
import { answerRefusal, book, notWaiting } from "../asking"
import { askedId, nothingToPick, type AskTaken, type TakenBack, type Delivered, type Delivery, type Hook, type Interrupt, type ItemRef, type Launched, type ProgramEvent, type ResumeToken, type Running } from "../index"
import { FOUR_IMAGES, NO_WORDS, splitInline, withSelection } from "../attachments"
import { lines } from "../lines"
import { eventQueue } from "../queue"
import { allowed, question, type Question } from "./hook"
import { rpcOver, type Rpc } from "../rpc"
import { fieldsOf, isFields, parsed, type Fields } from "../fields"
import { following } from "./translate"

type Blocks = { readonly kind: "blocks"; readonly blocks: readonly Fields[] } | { readonly kind: "refused"; readonly why: string }

export const ASK_PATIENCE_MS = 150_000

export const PERMISSION_ASK = "session/request_permission"

export const NO_IMAGE_WORDS = NO_WORDS

export type Asking = {
  readonly world: World
  readonly hook: Hook
  readonly env: readonly (readonly [string, string])[]
  readonly cwd: string
  readonly runFolder: string
}

type Options = { readonly allow: string | null; readonly refuse: string | null }

const optionsOf = (params: Fields): Options => {
  const options = (Array.isArray(params.options) ? params.options : []).map(fieldsOf)
  const of = (kind: string): string | null => {
    const id = options.find((option) => option.kind === kind)?.optionId
    return typeof id === "string" ? id : null
  }
  return { allow: of("allow_once"), refuse: of("reject_once") ?? of("reject_always") }
}

const questionOf = (params: Fields, cwd: string): Question | null => {
  if (!isFields(params.toolCall)) return null
  const call = params.toolCall
  const input = isFields(call.rawInput) ? (call.rawInput as Json) : {}
  const kind = typeof call.kind === "string" ? call.kind : "other"
  const tool = typeof call.title === "string" && call.title !== "" ? call.title : kind
  return { tool, kind, input, cwd }
}

const selected = (optionId: string): Fields => ({ outcome: { outcome: "selected", optionId } })

const CANCELLED: Fields = { outcome: { outcome: "cancelled" } }

export const unshownTitle = (method: string): string => `OpenCode raised "${method}", which Tend cannot show. Dismiss it here; OpenCode hears that you declined.`

export const declinedUnshown = (method: string): string => `The person declined ${method}, which Tend could not show them.`

type Unshown = { readonly rpc: unknown; readonly method: string }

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
  const asks = book<Unshown>()
  const over = new AbortController()
  const follow = following()
  let listening = false
  let gone = false
  let prompting: number | null = null
  let compaction: number | null = null
  let compactionOutcome: ProgramEvent | null = null
  let summary = ""
  const summarising = new Set<ItemRef>()
  let early: readonly ProgramEvent[] = []

  const push = (events: readonly ProgramEvent[]): void => queue.push(...events)

  const judged = async (asked: Question, timer: AbortController): Promise<boolean> => {
    const handle = world.clock.setTimeout(() => timer.abort(), ASK_PATIENCE_MS)
    try {
      const said = await world.processes.run(
        { program: asking.hook.command, args: asking.hook.args, cwd: asking.runFolder, env: asking.env, stdin: new TextEncoder().encode(question(asked)) },
        timer.signal,
      )
      return allowed(said)
    } catch {
      return false
    } finally {
      world.clock.clearTimeout(handle)
    }
  }

  const permission = async (id: unknown, params: Fields): Promise<void> => {
    const { allow, refuse } = optionsOf(params)
    const asked = questionOf(params, asking.cwd)
    const toolCall = fieldsOf(params.toolCall).toolCallId
    const decline = (): Fields => {
      if (typeof toolCall === "string") follow.declined(toolCall)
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
    if (!pending.has(id)) return
    pending.delete(id)
    await rpc.reply(id, yes ? selected(allow) : decline())
  }

  const takenBack = (because: TakenBack): readonly ProgramEvent[] => {
    const open = asks.open()
    for (const held of open) void rpc.refuse(held.spelling.rpc, declinedUnshown(held.spelling.method))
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
    if (method === PERMISSION_ASK) await permission(id, params)
    else if (method.startsWith("fs/") || method.startsWith("terminal/")) await rpc.refuse(id, `Tend does not serve ${method}`)
    else push([asks.raise(nothingToPick(askedId(String(id)), unshownTitle(method)), { rpc: id, method })])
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
    const message = fieldsOf(frame.error).message
    return [...back, ...follow.failedTurn(typeof message === "string" ? message : "OpenCode reported an error.")]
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
    if (!listening) {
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
    const links = split.others.map((file) => ({ type: "resource_link", uri: `file://${file.path}`, name: file.name, mimeType: file.mimeType, size: file.sizeBytes }))
    const words = withSelection(delivery.text === "" && images.length + links.length > 0 ? NO_IMAGE_WORDS : delivery.text, delivery.pointed)
    return { kind: "blocks", blocks: [...(words === "" ? [] : [{ type: "text", text: words }]), ...images, ...links] }
  }

  const running = (conversation: string): Running => ({
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode !== "prompt") return { kind: "unsupported", mode: delivery.mode }
      if (prompting !== null) return { kind: "busy" }
      const made = blocks(delivery)
      if (made.kind === "refused") return made
      const prompt = made.blocks
      follow.turnStarted()
      const asked = rpc.request("session/prompt", { sessionId: conversation, prompt })
      prompting = asked.id
      push([{ kind: "turn-started" }])
      if (await asked.sent) return { kind: "taken" }
      if (prompting === asked.id) prompting = null
      return { kind: "gone" }
    },
    events: () => queue.events(),
    compact: async (): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (prompting !== null) return { kind: "busy" }
      follow.turnStarted()
      const asked = rpc.request("session/prompt", { sessionId: conversation, prompt: [{ type: "text", text: "/compact" }] })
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
      const sent = await rpc.notify("session/cancel", { sessionId: conversation })
      push(cancelAsks("stopped"))
      return sent ? { kind: "accepted" } : { kind: "nothing-running" }
    },
    answer: async (id, answer): Promise<AskTaken> => {
      const held = asks.held(id)
      if (held === null || gone) return notWaiting("OpenCode", id)
      const wrong = answerRefusal(held.asked, answer)
      if (wrong !== null) return { kind: "refused", why: wrong }
      asks.answered(id)
      return (await rpc.refuse(held.spelling.rpc, declinedUnshown(held.spelling.method))) ? { kind: "taken" } : notWaiting("OpenCode", id)
    },
  })

  const opened = (token: ResumeToken): void => {
    listening = true
    push([{ kind: "resumable", token }, ...early])
    early = []
  }

  return { rpc, running, opened, end }
}

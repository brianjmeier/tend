import type { Json } from "../../../protocol/src/index"
import type { Piped, World } from "../../../world/src/index"
import type { Delivered, Delivery, Hook, Interrupt, Launched, ProgramEvent, ResumeToken, Running } from "../index"
import { lines } from "../lines"
import { allowed, question, type Question } from "./hook"
import { rpcOver, type Rpc } from "./rpc"
import { fieldsOf, isFields, parsed, type Fields } from "../fields"
import { following } from "./translate"

export const ASK_PATIENCE_MS = 150_000

export const PERMISSION_ASK = "session/request_permission"

export const NO_IMAGE_WORDS = "Please inspect the attached files."

export type Asking = {
  readonly world: World
  readonly hook: Hook
  readonly env: readonly (readonly [string, string])[]
  readonly cwd: string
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

export type Conversation = {
  readonly rpc: Rpc
  running(conversation: string): Running
  opened(token: ResumeToken): void
  end(): void
}

export const conversation = (piped: Piped, launched: Launched, asking: Asking, signal: AbortSignal): Conversation => {
  const { world } = asking
  const rpc = rpcOver(piped.input)
  const queued: ProgramEvent[] = [{ kind: "launched", launched }]
  const wakes: (() => void)[] = []
  const pending = new Map<unknown, AbortController>()
  const over = new AbortController()
  const follow = following()
  let listening = false
  let ended = false
  let gone = false
  let prompting: number | null = null

  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken()
  }

  const push = (events: readonly ProgramEvent[]): void => {
    queued.push(...events)
    wake()
  }

  const judged = async (asked: Question, timer: AbortController): Promise<boolean> => {
    const handle = world.clock.setTimeout(() => timer.abort(), ASK_PATIENCE_MS)
    try {
      const said = await world.processes.run(
        { program: asking.hook.command, args: asking.hook.args, cwd: asking.cwd, env: asking.env, stdin: new TextEncoder().encode(question(asked)) },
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

  const cancelAsks = (): void => {
    for (const [id, timer] of [...pending.entries()]) {
      pending.delete(id)
      timer.abort()
      void rpc.reply(id, CANCELLED)
    }
  }

  const answer = async (id: unknown, method: string, params: Fields): Promise<void> => {
    if (method === PERMISSION_ASK) await permission(id, params)
    else if (method.startsWith("fs/") || method.startsWith("terminal/")) await rpc.refuse(id, `Tend does not serve ${method}`)
    else await rpc.refuse(id, `Tend declined ${method}, which it cannot show the person.`)
  }

  const answeredPrompt = (frame: Fields): void => {
    if (prompting === null || frame.id !== prompting || Object.hasOwn(frame, "method")) return
    prompting = null
    cancelAsks()
    if (frame.error !== undefined) {
      const message = fieldsOf(frame.error).message
      push(follow.failedTurn(typeof message === "string" ? message : "OpenCode reported an error."))
    }
  }

  const heard = (line: string): void => {
    const frame = parsed(line)
    const method = frame === null || typeof frame.method !== "string" ? null : frame.method
    if (frame !== null && method === null) rpc.heard(frame)
    if (frame !== null && method !== null && Object.hasOwn(frame, "id")) void answer(frame.id, method, fieldsOf(frame.params))
    if (!listening) return
    const events = follow.heard(line)
    if (frame !== null) answeredPrompt(frame)
    push(events)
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
    const exit = await piped.group.wait()
    push([{ kind: "exited", code: exit.kind === "code" ? exit.code : null }])
    ended = true
    wake()
  }

  const end = (): void => {
    over.abort()
    void piped.input.close().catch(() => null)
    void piped.group.kill()
  }

  if (signal.aborted) end()
  signal.addEventListener("abort", end, { once: true })
  void read()

  const blocks = (delivery: Delivery): readonly Fields[] => {
    const images = delivery.images.map((image) => ({ type: "image", data: image.base64, mimeType: image.mimeType }))
    const words = delivery.text === "" && images.length > 0 ? NO_IMAGE_WORDS : delivery.text
    return [...(words === "" ? [] : [{ type: "text", text: words }]), ...images]
  }

  const running = (conversation: string): Running => ({
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode !== "prompt") return { kind: "unsupported", mode: delivery.mode }
      if (prompting !== null) return { kind: "busy" }
      follow.turnStarted()
      const asked = rpc.request("session/prompt", { sessionId: conversation, prompt: blocks(delivery) })
      prompting = asked.id
      push([{ kind: "turn-started" }])
      if (await asked.sent) return { kind: "taken" }
      if (prompting === asked.id) prompting = null
      return { kind: "gone" }
    },
    events: async function* () {
      while (!ended || queued.length > 0) {
        const event = queued.shift()
        if (event === undefined) await new Promise<void>((resolve) => { wakes.push(resolve) })
        else yield event
      }
    },
    stop: async (): Promise<Interrupt> => {
      if (gone || prompting === null) return { kind: "nothing-running" }
      const sent = await rpc.notify("session/cancel", { sessionId: conversation })
      cancelAsks()
      return sent ? { kind: "accepted" } : { kind: "nothing-running" }
    },
  })

  const opened = (token: ResumeToken): void => {
    listening = true
    push([{ kind: "resumable", token }])
  }

  return { rpc, running, opened, end }
}

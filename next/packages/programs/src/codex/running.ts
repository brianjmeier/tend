import type { Json } from "../../../protocol/src/index"
import type { Piped, World } from "../../../world/src/index"
import { answerRefusal, book, notWaiting } from "../asking"
import { askedId, type AskTaken, type TakenBack, type Delivered, type Delivery, type Hook, type Interrupt, type Launched, type ProgramEvent, type Running } from "../index"
import { elicitationOf, questionsAsked, spelled, type Spelling } from "./asks"
import { attachedFileLine, CODEX_LIMITS, isImage, tooManyFiles, withAttachmentManifest, wordsWithImages } from "../attachments"
import { lines } from "../lines"

type Given = { readonly kind: "given"; readonly fields: Fields } | { readonly kind: "refused"; readonly why: string }
import { accepted, PATCH, question, SHELL, type Question } from "./hook"
import { rpcOver, type Rpc } from "./rpc"
import { fieldsOf, parsed, type Fields } from "../fields"
import { following } from "./translate"

export const ASK_PATIENCE_MS = 150_000

export const COMMAND_ASK = "item/commandExecution/requestApproval"

export const CHANGE_ASK = "item/fileChange/requestApproval"

export const PERMISSIONS_ASK = "item/permissions/requestApproval"

export const ELICITATION_ASK = "mcpServer/elicitation/request"

export const QUESTIONS_ASK = "item/tool/requestUserInput"

export const NO_TURN_TO_STEER = "Codex has no running turn to steer."

const DECISIONS = ["accept", "acceptForSession", "decline"]

export type Asking = {
  readonly world: World
  readonly hook: Hook
  readonly env: readonly (readonly [string, string])[]
  readonly cwd: string
}

const decisionsOf = (available: unknown): readonly string[] => {
  const named = Array.isArray(available) ? available.filter((decision): decision is string => typeof decision === "string" && decision !== "cancel") : DECISIONS
  return named.length === 0 ? DECISIONS : named
}

const gateable = (params: Fields): boolean => {
  const decisions = decisionsOf(params.availableDecisions)
  return decisions.includes("accept") && decisions.includes("decline")
}

const folderOf = (params: Fields, work: string): string => (typeof params.cwd === "string" && params.cwd.startsWith("/") ? params.cwd : work)

const commandAsked = (params: Fields, work: string): readonly Question[] => {
  if (typeof params.command !== "string" || params.kind === "writeStdin" || !gateable(params)) return []
  return [{ tool: SHELL, input: { command: params.command }, cwd: folderOf(params, work) }]
}

const changeAsked = (params: Fields, work: string, changes: ReadonlyMap<string, readonly Fields[]>): readonly Question[] => {
  if (params.grantRoot !== undefined && params.grantRoot !== null) return []
  const held = typeof params.itemId === "string" ? (changes.get(params.itemId) ?? []) : []
  const edits = held.flatMap((change): Question[] => (typeof change.path === "string" ? [{ tool: PATCH, input: change as Json, cwd: work }] : []))
  return edits.length === held.length ? edits : []
}

export type Conversation = {
  readonly rpc: Rpc
  running(thread: string, facts: Fields): Running
  end(): void
}

export const conversation = (piped: Piped, launched: Launched, asking: Asking, signal: AbortSignal): Conversation => {
  const { world } = asking
  const rpc = rpcOver(piped.input)
  const queued: ProgramEvent[] = [{ kind: "launched", launched }]
  const wakes: (() => void)[] = []
  const changes = new Map<string, readonly Fields[]>()
  const asks = book<Spelling>()
  const over = new AbortController()
  const follow = following()
  let ended = false
  let gone = false
  let busy = false
  let turn: string | null = null

  const wake = (): void => {
    for (const woken of wakes.splice(0)) woken()
  }

  const push = (event: ProgramEvent): void => {
    queued.push(event)
    wake()
  }

  const judged = async (asked: Question): Promise<boolean> => {
    const timer = new AbortController()
    const stop = (): void => timer.abort()
    over.signal.addEventListener("abort", stop, { once: true })
    const handle = world.clock.setTimeout(stop, ASK_PATIENCE_MS)
    try {
      const said = await world.processes.run(
        { program: asking.hook.command, args: asking.hook.args, cwd: asking.cwd, env: asking.env, stdin: new TextEncoder().encode(question(asked)) },
        timer.signal,
      )
      return accepted(said)
    } catch {
      return false
    } finally {
      world.clock.clearTimeout(handle)
      over.signal.removeEventListener("abort", stop)
    }
  }

  const allJudged = async (asked: readonly Question[]): Promise<boolean> => {
    if (asked.length === 0) return false
    for (const one of asked) {
      if (!(await judged(one))) return false
    }
    return true
  }

  const answer = async (id: unknown, method: string, params: Fields): Promise<void> => {
    if (method === COMMAND_ASK || method === CHANGE_ASK) {
      const asked = method === COMMAND_ASK ? commandAsked(params, asking.cwd) : changeAsked(params, asking.cwd, changes)
      await rpc.reply(id, { decision: (await allJudged(asked)) ? "accept" : "decline" })
    } else if (method === PERMISSIONS_ASK) {
      await rpc.reply(id, { permissions: {}, scope: "turn" })
    } else if (method === ELICITATION_ASK || method === QUESTIONS_ASK) {
      const raised = method === QUESTIONS_ASK ? questionsAsked(id, params) : elicitationOf(id, params)
      push(asks.raise(raised.asked, raised.spelling))
    } else {
      await rpc.refuse(id, `Tend does not serve ${method} requests.`)
    }
  }

  const takenBack = (because: TakenBack): void => {
    for (const event of asks.backAll(because)) push(event)
  }

  const kept = (method: string, params: Fields): void => {
    if (method === "serverRequest/resolved" && params.requestId !== undefined) for (const event of asks.back(askedId(String(params.requestId)), "program")) push(event)
    const item = fieldsOf(params.item)
    const named = typeof item.id === "string" ? item.id : null
    if (method === "turn/started") {
      const id = fieldsOf(params.turn).id
      turn = typeof id === "string" ? id : null
    }
    if (method === "turn/completed") {
      takenBack("turn-ended")
      turn = null
      busy = false
      changes.clear()
    }
    if (method === "item/started" && item.type === "fileChange" && named !== null) changes.set(named, (Array.isArray(item.changes) ? item.changes : []).map(fieldsOf))
    if (method === "item/completed" && named !== null) changes.delete(named)
  }

  const heard = (line: string): void => {
    const frame = parsed(line)
    const method = frame === null || typeof frame.method !== "string" ? null : frame.method
    if (frame !== null && method === null) rpc.heard(frame)
    if (frame !== null && method !== null && Object.hasOwn(frame, "id")) void answer(frame.id, method, fieldsOf(frame.params))
    if (frame !== null && method !== null && !Object.hasOwn(frame, "id")) kept(method, fieldsOf(frame.params))
    for (const event of follow(line)) push(event)
  }

  const read = async (): Promise<void> => {
    await (async () => {
      for await (const line of lines(piped.output)) heard(line)
    })().catch(() => null)
    gone = true
    busy = false
    turn = null
    takenBack("exited")
    rpc.end()
    over.abort()
    const exit = await piped.group.wait()
    push({ kind: "exited", code: exit.kind === "code" ? exit.code : null })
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

  const input = (delivery: Delivery): Given => {
    if (delivery.attachments.length > CODEX_LIMITS.attachments) return { kind: "refused", why: tooManyFiles(CODEX_LIMITS) }
    const images = delivery.attachments.filter(isImage).map((image) => ({ type: "localImage", path: image.path }))
    const manifest = delivery.attachments.filter((file) => !isImage(file)).map(attachedFileLine)
    const text = withAttachmentManifest(wordsWithImages(delivery.text, images.length), manifest)
    return { kind: "given", fields: { input: [...(text === "" ? [] : [{ type: "text", text, textElements: [] }]), ...images] } }
  }

  const running = (thread: string, facts: Fields): Running => ({
    deliver: async (delivery): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (delivery.mode === "queue" || delivery.mode === "followUp") return { kind: "unsupported", mode: delivery.mode }
      const asked = input(delivery)
      if (asked.kind === "refused") return asked
      const given = asked.fields
      if (delivery.mode === "steer") {
        const steering = turn
        if (!busy || steering === null) return { kind: "refused", why: NO_TURN_TO_STEER }
        const steered = await rpc.request("turn/steer", { threadId: thread, ...given, expectedTurnId: steering })
        if (steered.kind === "result") return { kind: "taken" }
        if (steered.kind === "gone") return { kind: "gone" }
        return turn === steering ? { kind: "refused", why: steered.why } : { kind: "refused", why: NO_TURN_TO_STEER }
      }
      if (busy) return { kind: "busy" }
      busy = true
      const started = await rpc.request("turn/start", { threadId: thread, ...given, ...facts })
      if (started.kind === "result") {
        const id = fieldsOf(started.result.turn).id
        if (busy && turn === null && typeof id === "string") turn = id
        return { kind: "taken" }
      }
      busy = false
      return started.kind === "gone" ? { kind: "gone" } : { kind: "refused", why: started.why }
    },
    events: async function* () {
      while (!ended || queued.length > 0) {
        const event = queued.shift()
        if (event === undefined) await new Promise<void>((resolve) => { wakes.push(resolve) })
        else yield event
      }
    },
    stop: async (): Promise<Interrupt> => {
      const stopping = turn
      if (gone || stopping === null) return { kind: "nothing-running" }
      takenBack("stopped")
      const stopped = await rpc.request("turn/interrupt", { threadId: thread, turnId: stopping })
      if (stopped.kind === "result") return { kind: "accepted" }
      if (stopped.kind === "gone") return { kind: "nothing-running" }
      return { kind: "refused", why: `Codex would not interrupt its turn: ${stopped.why}` }
    },
    compact: async (): Promise<Delivered> => {
      if (gone) return { kind: "gone" }
      if (busy) return { kind: "busy" }
      busy = true
      const asked = await rpc.request("thread/compact/start", { threadId: thread })
      if (asked.kind === "result") return { kind: "taken" }
      busy = false
      return asked.kind === "gone" ? { kind: "gone" } : { kind: "refused", why: asked.why }
    },
    answer: async (id, answer): Promise<AskTaken> => {
      const held = asks.held(id)
      if (held === null || gone) return notWaiting("Codex", id)
      const wrong = answerRefusal(held.asked, answer)
      if (wrong !== null) return { kind: "refused", why: wrong }
      const reply = spelled(held.spelling, answer)
      if (reply.kind === "refused") return { kind: "refused", why: reply.why }
      asks.answered(id)
      const sent = reply.kind === "reply" ? await rpc.reply(held.spelling.rpc, reply.result) : await rpc.refuse(held.spelling.rpc, reply.why)
      return sent ? { kind: "taken" } : notWaiting("Codex", id)
    },
  })

  return { rpc, running, end }
}
